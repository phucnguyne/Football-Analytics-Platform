import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import type { AuthPurpose, Prisma } from '@app/database'
import prisma from '@app/database/src/client'
import { env } from '@/lib/env'
import { safeCallbackPath } from '@/lib/login-link'
import { sealMail } from './mail-payload'
import { hashPassword, validateNewPassword, verifyPassword } from './password'

type Locale = 'vi' | 'en'
const MINUTE = 60_000
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')
const labels = {
  en: { REGISTER: 'Verify your email', LEGACY_VERIFY: 'Verify your existing account', RESET: 'Reset your password' },
  vi: { REGISTER: 'Xác minh địa chỉ email', LEGACY_VERIFY: 'Xác minh tài khoản hiện có', RESET: 'Đặt lại mật khẩu' },
}

async function lockIdentity(tx: Prisma.TransactionClient, email: string) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('identity:' || ${email}, 0))`
}

async function invalidate(tx: Prisma.TransactionClient, purpose: AuthPurpose, email: string, now: Date) {
  await tx.authToken.updateMany({
    where: { purpose, email, consumedAt: null },
    data: { consumedAt: now },
  })
  await tx.authEmailJob.deleteMany({ where: { token: { purpose, email } } })
}

async function lookupIdentity(tx: Prisma.TransactionClient, email: string) {
  // Include legacy collision groups even when their unique key is still null.
  const [identity] = await tx.$queryRaw<{ id: string; emailVerified: Date | null; role: string; hasPassword: boolean; normalizedEmail: string | null }[]>`
    SELECT id, "emailVerified", role::text, password IS NOT NULL AS "hasPassword", "normalizedEmail" FROM public.users
    WHERE public.normalize_account_email(email) = ${email}
    ORDER BY id LIMIT 1
  `
  return identity
}

export async function requestAccountLink(
  purpose: AuthPurpose, email: string, locale: Locale, callback: unknown,
) {
  const now = new Date()
  const lifetime = purpose === 'RESET' ? 30 * MINUTE : 24 * 60 * MINUTE
  const callbackPath = safeCallbackPath(callback)
  const token = randomBytes(32).toString('base64url')
  const hash = tokenHash(token)
  const url = new URL(purpose === 'RESET' ? '/reset-password' : '/verify-email', new URL(env.NEXTAUTH_URL).origin)
  url.hash = new URLSearchParams({ token, ...(purpose === 'LEGACY_VERIFY' ? { legacy: '1' } : {}) }).toString()
  const subject = labels[locale][purpose]
  const text = locale === 'vi'
    ? `${subject}\n\n${url.href}\n\nLiên kết hết hạn sau ${purpose === 'RESET' ? '30 phút' : '24 giờ'}.\n`
    : `${subject}\n\n${url.href}\n\nThis link expires in ${purpose === 'RESET' ? '30 minutes' : '24 hours'}.\n`
  const payload = sealMail({ to: email, subject, text })

  await prisma.$transaction(async (tx) => {
    await lockIdentity(tx, email)
    const user = await lookupIdentity(tx, email)
    const recent = await tx.authToken.findFirst({
      where: { purpose, email, consumedAt: null, createdAt: { gt: new Date(now.getTime() - MINUTE) } },
      select: { hash: true },
    })
    if (recent) return
    const eligible = purpose === 'REGISTER' ? !user :
      !!user?.normalizedEmail && user.hasPassword && (purpose === 'RESET'
        ? !!user.emailVerified : !user.emailVerified && user.role === 'USER')
    if (!eligible) return

    await invalidate(tx, purpose, email, now)
    await tx.authToken.create({
      data: {
        hash, purpose, email, userId: user?.id, callbackPath,
        expiresAt: new Date(now.getTime() + lifetime),
        emailJob: { create: { payload } },
      },
    })
  })
}

export async function findAccountToken(token: string, purpose: AuthPurpose) {
  const entry = await prisma.authToken.findUnique({
    where: { hash: tokenHash(token) },
    include: { user: { select: { credentialVersion: true, password: purpose === 'LEGACY_VERIFY' } } },
  })
  return entry?.purpose === purpose && !entry.consumedAt && entry.expiresAt > new Date() ? entry : null
}

type Link = NonNullable<Awaited<ReturnType<typeof findAccountToken>>>

export async function redeemAccountLink(entry: Link, password: string) {
  const { purpose, hash, email } = entry
  let newPassword: string | undefined
  if (purpose === 'LEGACY_VERIFY') {
    if (!await verifyPassword(password, entry.user?.password)) return { error: 'invalidCredentials' } as const
  } else {
    if (!await validateNewPassword(password)) return { error: 'invalidPassword' } as const
    newPassword = await hashPassword(password)
  }

  return prisma.$transaction(async (tx) => {
    await lockIdentity(tx, email)
    const now = new Date()
    const claimed = await tx.authToken.updateMany({
      where: { hash, purpose, consumedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now },
    })
    if (!claimed.count) return { error: 'invalidLink' } as const

    if (purpose === 'REGISTER') {
      if (await lookupIdentity(tx, email)) {
        await tx.authEmailJob.deleteMany({ where: { tokenHash: hash } })
        return { error: 'invalidLink' } as const
      }
      await tx.user.create({
        data: { email, normalizedEmail: email, password: newPassword, emailVerified: now, role: 'USER' },
      })
    } else {
      const updated = await tx.user.updateMany({
        where: {
          id: entry.userId ?? '', normalizedEmail: email, credentialVersion: entry.user?.credentialVersion,
          ...(purpose === 'LEGACY_VERIFY'
            ? { emailVerified: null, role: 'USER' as const, password: entry.user?.password }
            : { emailVerified: { not: null } }),
        },
        data: purpose === 'LEGACY_VERIFY' ? { emailVerified: now } : {
          password: newPassword, credentialVersion: { increment: 1 },
        },
      })
      if (purpose === 'RESET' && updated.count && entry.userId) {
        await tx.session.deleteMany({ where: { userId: entry.userId } })
      }
      if (!updated.count) {
        await tx.authEmailJob.deleteMany({ where: { tokenHash: hash } })
        return { error: 'invalidLink' } as const
      }
    }

    await invalidate(tx, purpose, email, now)
    return { email, callbackPath: safeCallbackPath(entry.callbackPath) } as const
  })
}
