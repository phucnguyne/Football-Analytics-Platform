import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { getServerSession, type NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import prisma from "@app/database/src/client";
import { normalizeEmail } from '@/lib/account/identity';
import { accountLinksEnabled, argonWritesEnabled, emailVerificationRequired } from '@/lib/account/config';
import { requestAccountVerification } from '@/lib/account/lifecycle';
import { hashPassword, isBcrypt, verifyPassword } from '@/lib/account/password';
import { accountLoginErrors, safeCallbackPath } from '@/lib/login-link';
import { env } from "@/lib/env";
import { reserveAccountAttempt, reserveLoginAttempt, resetLoginAttempts } from "@/lib/login-rate-limit";

const IDLE_SECONDS = 8 * 60 * 60;
const ABSOLUTE_SECONDS = 7 * 24 * 60 * 60;

function sessionKey(sid: string) {
  return createHash("sha256").update(sid).digest("hex");
}

export const authOptions: NextAuthOptions = {
  secret: env.NEXTAUTH_SECRET,
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email", placeholder: "you@example.com" },
        password: { label: "Password", type: "password" }
      },
      async authorize(credentials, request) {
        const originalEmail = typeof credentials?.email === "string" ? credentials.email : "";
        const email = normalizeEmail(originalEmail);
        const password = credentials?.password;
        if (!email || email.length > 254 || typeof password !== "string" || !password || password.length > 256) {
          return null;
        }

        try {
          const attempt = await reserveLoginAttempt(email, request.headers);
          if (!attempt) return null;

          const select = { id: true, email: true, username: true, password: true, emailVerified: true, role: true,
            normalizedEmail: true, credentialVersion: true } as const;
          const user = await prisma.user.findUnique({ where: { normalizedEmail: email }, select })
            ?? await prisma.user.findUnique({ where: { email: originalEmail.trim() }, select });

          if (!await verifyPassword(password, user?.password) || !user?.password) return null;

          if (emailVerificationRequired() && (!user.emailVerified || !user.normalizedEmail)) {
            if (user.role !== 'USER' || !user.normalizedEmail || !accountLinksEnabled('LEGACY_VERIFY')) {
              throw new Error(accountLoginErrors.support);
            }
            if (await reserveAccountAttempt('ask:LEGACY_VERIFY', email, request.headers)) {
              const locale = request.body?.locale === 'vi' ? 'vi' : 'en';
              await requestAccountVerification('LEGACY_VERIFY', email, locale, request.body?.callbackUrl);
            }
            throw new Error(accountLoginErrors.verification);
          }

          if (argonWritesEnabled() && isBcrypt(user.password) && user.normalizedEmail) {
            const upgraded = await hashPassword(password);
            await prisma.user.updateMany({
              where: { id: user.id, credentialVersion: user.credentialVersion, password: user.password },
              data: { password: upgraded },
            });
          }
          await resetLoginAttempts(attempt);
          return { id: user.id, email: user.email, name: user.username, credentialVersion: user.credentialVersion };
        } catch (error) {
          if (error instanceof Error && (error.message === accountLoginErrors.verification ||
              error.message === accountLoginErrors.support)) throw error;
          console.error("Credentials sign-in failed", error instanceof Error ? error.name : "UnknownError");
          return null;
        }
      }
    })
  ],
  useSecureCookies: new URL(env.NEXTAUTH_URL).protocol === "https:",
  session: {
    strategy: "jwt",
    maxAge: IDLE_SECONDS,
  },
  callbacks: {
    async redirect({ url, baseUrl }) {
      const origin = new URL(baseUrl).origin;
      const relative = url.startsWith(origin + '/') ? url.slice(origin.length) : url;
      return origin + safeCallbackPath(relative);
    },
    async jwt({ token, user }) {
      if (user) {
        const sid = randomUUID();
        const now = new Date();
        const expires = new Date(now.getTime() + ABSOLUTE_SECONDS * 1000);
        await prisma.$transaction(async (tx) => {
          const [identity] = await tx.$queryRaw<{ credentialVersion: number; emailVerified: Date | null; normalizedEmail: string | null }[]>`
            SELECT "credentialVersion", "emailVerified", "normalizedEmail" FROM public.users
            WHERE id = ${user.id} FOR UPDATE
          `;
          if (identity?.credentialVersion !== user.credentialVersion || !identity ||
              (emailVerificationRequired() && (!identity.emailVerified || !identity.normalizedEmail))) {
            throw new Error("Credentials changed");
          }
          await tx.session.deleteMany({ where: { userId: user.id, expires: { lte: now } } });
          await tx.session.create({ data: { sessionToken: sessionKey(sid), userId: user.id, expires } });
        });
        return { sub: user.id, sid };
      }

      if (!token.sid || !token.sub) throw new Error("Invalid session");
      const active = await prisma.session.findUnique({
        where: { sessionToken: sessionKey(token.sid) },
        select: {
          id: true, expires: true,
          user: { select: { id: true, email: true, username: true, avatar: true, role: true,
            emailVerified: true, normalizedEmail: true } },
        },
      });
      if (!active || active.user.id !== token.sub || active.expires.getTime() <= Date.now() ||
          (emailVerificationRequired() && (!active.user.emailVerified || !active.user.normalizedEmail))) {
        throw new Error("Invalid session");
      }

      return {
        sub: active.user.id,
        sid: token.sid,
        email: active.user.email,
        name: active.user.username,
        picture: active.user.avatar,
        role: active.user.role,
        absoluteExpires: active.expires.getTime(),
        sessionId: active.id,
      };
    },
    async session({ session, token }) {
      return {
        expires: new Date(Math.min(Date.parse(session.expires), token.absoluteExpires!)).toISOString(),
        sessionId: token.sessionId!,
        user: { id: token.sub!, email: token.email, name: token.name, image: token.picture, role: token.role! },
      };
    },
  },
  events: {
    async signOut({ token }) {
      if (token?.sid && token.sub) {
        await prisma.session.deleteMany({ where: { sessionToken: sessionKey(token.sid), userId: token.sub } });
      }
    },
  },
  logger: {
    error(code) { console.error("NextAuth error:", code); },
  },
  pages: {
    signIn: "/login",
  }
};

export function getCurrentSession() {
  return getServerSession(authOptions);
}

export async function getCurrentUser() {
  const session = await getCurrentSession();
  return session?.user ?? null;
}

export async function getUserId() {
  return (await getCurrentUser())?.id ?? null;
}
