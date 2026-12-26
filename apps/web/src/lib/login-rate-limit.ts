import "server-only";
import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import prisma from "@app/database/src/client";
import { env } from "@/lib/env"
import { normalizeEmail } from '@/lib/account/identity';
import { logSecurityWarning } from '@/lib/server-logger';

const MAX_ATTEMPTS_PER_EMAIL = 5;
const MAX_ATTEMPTS_PER_IP = 30;
const MAX_UNATTRIBUTED_ATTEMPTS = 120;

function bucketKey(purpose: string, scope: "email" | "ip" | "fallback", value: string) {
  return createHmac("sha256", env.NEXTAUTH_SECRET)
    .update(`${purpose}:${scope}:${value}`)
    .digest("hex");
}

async function reserveAttempt(key: string, limit: number) {
  // The UPSERT checks and consumes a slot atomically across app instances.
  const [attempt] = await prisma.$queryRaw<{ expiresAt: Date; attempts: number }[]>`
    INSERT INTO "login_attempts" AS bucket ("key", "attempts", "expiresAt")
    VALUES (${key}, 1, CURRENT_TIMESTAMP + INTERVAL '15 minutes')
    ON CONFLICT ("key") DO UPDATE SET
      "attempts" = CASE WHEN bucket."expiresAt" <= CURRENT_TIMESTAMP
                        THEN 1 ELSE bucket."attempts" + 1 END,
      "expiresAt" = CASE WHEN bucket."expiresAt" <= CURRENT_TIMESTAMP
                         THEN EXCLUDED."expiresAt" ELSE bucket."expiresAt" END
    WHERE bucket."expiresAt" <= CURRENT_TIMESTAMP OR bucket."attempts" < ${limit}
    RETURNING "expiresAt", "attempts"
  `;
  return attempt;
}

export async function reserveAccountAttempt(
  purpose: string,
  email: string | null,
  headers: Record<string, unknown> | undefined,
) {
  const isLogin = purpose === 'login';
  const forwardedIp = process.env.VERCEL === "1"
    ? headers?.["x-vercel-forwarded-for"]
    : process.env.AUTH_TRUST_PROXY_IP === "true" ? headers?.["x-real-ip"] : undefined;
  const ip = typeof forwardedIp === "string" ? forwardedIp.trim() : "";
  const trustedIp = isIP(ip);
  const sourceKey = trustedIp ? bucketKey(purpose, "ip", ip) : bucketKey(purpose, "fallback", "unattributed");
  const sourceLimit = trustedIp ? (isLogin ? MAX_ATTEMPTS_PER_IP : 20) : MAX_UNATTRIBUTED_ATTEMPTS;
  const sourceAttempt = await reserveAttempt(sourceKey, sourceLimit);
  if (!sourceAttempt) return null;
  if (isLogin && sourceAttempt.attempts === sourceLimit) {
    logSecurityWarning('login_source_rate_threshold', { status: 429, scope: trustedIp ? 'ip' : 'unattributed', limit: sourceLimit });
  }

  if (Math.random() < 0.01) {
    await prisma.$executeRaw`
      DELETE FROM "login_attempts" WHERE "key" IN (
        SELECT "key" FROM "login_attempts"
        WHERE "expiresAt" <= CURRENT_TIMESTAMP
        ORDER BY "expiresAt"
        LIMIT 1000 FOR UPDATE SKIP LOCKED
      )
    `;
  }

  // Unknown and expired tokens have no email bucket. The request still uses its source limit.
  if (email === null) return { key: sourceKey, expiresAt: sourceAttempt.expiresAt };

  const key = bucketKey(purpose, "email", normalizeEmail(email));
  const attempt = await reserveAttempt(key, isLogin ? MAX_ATTEMPTS_PER_EMAIL : 5);
  return attempt ? { key, expiresAt: attempt.expiresAt } : null;
}

export async function recordRegistrationVolume() {
  const limit = 30;
  const batch = await reserveAttempt(bucketKey('signup-volume', 'fallback', 'all'), limit);
  if (batch?.attempts === limit) logSecurityWarning('registration_volume_threshold', { count: limit, windowSeconds: 900 });
}

export function reserveLoginAttempt(email: string, headers: Record<string, unknown> | undefined) {
  return reserveAccountAttempt('login', email, headers);
}

export async function resetLoginAttempts(attempt: { key: string; expiresAt: Date }) {
  await prisma.$executeRaw`
    DELETE FROM "login_attempts"
    WHERE "key" = ${attempt.key} AND "expiresAt" = ${attempt.expiresAt}
  `;
}
