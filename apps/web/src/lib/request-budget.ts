import 'server-only'
import { createHmac } from 'node:crypto'
import { isIP } from 'node:net'
import prisma from '@app/database/src/client'
import { env } from '@/lib/env'

export async function reserveRequestBudget(scope: string, limit: number, seconds: number) {
  const key = createHmac('sha256', env.NEXTAUTH_SECRET).update(`request-budget:${scope}`).digest('hex')
  const [allowed] = await prisma.$queryRaw<{ attempts: number }[]>`
    INSERT INTO public.login_attempts AS bucket (key, attempts, "expiresAt")
    VALUES (${key}, 1, CURRENT_TIMESTAMP + make_interval(secs => ${seconds}::double precision))
    ON CONFLICT (key) DO UPDATE SET
      attempts = CASE WHEN bucket."expiresAt" <= CURRENT_TIMESTAMP THEN 1 ELSE bucket.attempts + 1 END,
      "expiresAt" = CASE WHEN bucket."expiresAt" <= CURRENT_TIMESTAMP THEN EXCLUDED."expiresAt" ELSE bucket."expiresAt" END
    WHERE bucket."expiresAt" <= CURRENT_TIMESTAMP OR bucket.attempts < ${limit}
    RETURNING attempts
  `
  return !!allowed
}

const providerLimits = {
  'football-data': { minute: 4, day: 480 },
  'api-football': { minute: 6, day: 60 },
} as const

export async function reserveProviderRequest(provider: keyof typeof providerLimits) {
  const limits = providerLimits[provider]
  return await reserveRequestBudget(`${provider}:minute`, limits.minute, 60) &&
    await reserveRequestBudget(`${provider}:day`, limits.day, 86_400)
}

export async function reservePublicRead(headers: Headers) {
  const forwarded = process.env.VERCEL === '1' ? headers.get('x-vercel-forwarded-for')
    : process.env.AUTH_TRUST_PROXY_IP === 'true' ? headers.get('x-real-ip') : null
  const address = forwarded?.trim() ?? ''
  const trusted = isIP(address) !== 0
  if (!await reserveRequestBudget(`public:${trusted ? address : 'unattributed'}`, trusted ? 150 : 1200, 60)) return false
  const allowed = await reserveRequestBudget('public:all', 3000, 60)
  if (allowed && Math.random() < 0.01) {
    await prisma.$executeRaw`
      DELETE FROM public.login_attempts WHERE key IN (
        SELECT key FROM public.login_attempts WHERE "expiresAt" <= CURRENT_TIMESTAMP
        ORDER BY "expiresAt" LIMIT 1000 FOR UPDATE SKIP LOCKED
      )
    `.catch(() => undefined)
  }
  return allowed
}
