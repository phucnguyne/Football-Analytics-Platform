import 'server-only'
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import type { AuthPurpose } from '@app/database'
import prisma from '@app/database/src/client'
import { env } from '@/lib/env'
import { safeCallbackPath } from '@/lib/login-link'
import { sealMail } from './mail-payload'
import { getNewPasswordError, hashPassword, verifyPassword } from './password'

type IdentityTransaction = Pick<typeof prisma, '$queryRaw' | 'authToken' | 'authEmailJob'>
type Locale = 'vi' | 'en'
const MINUTE = 60_000
const CODE_LIFETIME = 10 * MINUTE
const MAX_CODE_ATTEMPTS = 5
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')
const hashCode = (challenge: string, code: string) => createHmac('sha256', env.NEXTAUTH_SECRET)
  .update(`account-code:${challenge}:${code}`).digest('hex')
const labels = {
  en: { REGISTER: 'Verify your email', LEGACY_VERIFY: 'Verify your existing account', RESET: 'Reset your password' },
  vi: { REGISTER: 'Xác minh địa chỉ email', LEGACY_VERIFY: 'Xác minh tài khoản hiện có', RESET: 'Đặt lại mật khẩu' },
}

async function lockIdentity(tx: IdentityTransaction, email: string) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('identity:' || ${email}, 0))`
}

async function invalidate(tx: IdentityTransaction, purpose: AuthPurpose, email: string, now: Date) {
  await tx.authToken.updateMany({
    where: { purpose, email, consumedAt: null },
    data: { consumedAt: now },
  })
  await tx.authEmailJob.deleteMany({ where: { token: { purpose, email } } })
}

async function lookupIdentity(tx: IdentityTransaction, email: string) {
  // Include legacy collision groups even when their unique key is still null.
  const [identity] = await tx.$queryRaw<{ id: string; emailVerified: Date | null; role: string; hasPassword: boolean; normalizedEmail: string | null }[]>`
    SELECT id, "emailVerified", role::text, password IS NOT NULL AS "hasPassword", "normalizedEmail" FROM public.users
    WHERE public.normalize_account_email(email) = ${email}
    ORDER BY id LIMIT 1
  `
  return identity
}

export async function requestAccountVerification(
  purpose: AuthPurpose, email: string, locale: Locale, callback: unknown,
) {
  const callbackPath = safeCallbackPath(callback)
  await prisma.$transaction(async (tx) => {
    await lockIdentity(tx, email)
    const now = new Date()
    const user = await lookupIdentity(tx, email)
    const previous = await tx.authToken.findFirst({
      where: { purpose, email, consumedAt: null },
      orderBy: { createdAt: 'desc' },
      select: { hash: true, codeHash: true, createdAt: true },
    })
    if (previous && previous.createdAt.getTime() > now.getTime() - MINUTE) return
    const eligible = purpose === 'REGISTER' ? !user :
      !!user?.normalizedEmail && user.hasPassword && (purpose === 'RESET'
        ? !!user.emailVerified : !user.emailVerified && user.role === 'USER')
    if (!eligible) return

    const token = randomBytes(32).toString('base64url')
    const hash = tokenHash(token)
    const subject = labels[locale][purpose]
    let text: string
    let codeHash: string | undefined
    if (purpose === 'LEGACY_VERIFY') {
      const url = new URL('/verify-email', new URL(env.NEXTAUTH_URL).origin)
      url.hash = new URLSearchParams({ token, legacy: '1' }).toString()
      text = locale === 'vi' ? `${subject}\n\n${url.href}\n\nLiên kết hết hạn sau 24 giờ.\n`
        : `${subject}\n\n${url.href}\n\nThis link expires in 24 hours.\n`
    } else {
      let code: string
      do {
        code = randomInt(1_000_000).toString().padStart(6, '0')
      } while (previous?.codeHash && hashCode(previous.hash, code) === previous.codeHash)
      codeHash = hashCode(hash, code)
      text = locale === 'vi' ? `${subject}\n\nMã xác minh: ${code}\n\nMã dùng một lần và hết hạn sau 10 phút.\n`
        : `${subject}\n\nVerification code: ${code}\n\nThis code can be used once and expires in 10 minutes.\n`
    }
    const payload = sealMail({ to: email, subject, text })
    await invalidate(tx, purpose, email, now)
    await tx.authToken.create({
      data: {
        hash, purpose, email, userId: user?.id, callbackPath, codeHash,
        expiresAt: new Date(now.getTime() + (codeHash ? CODE_LIFETIME : 24 * 60 * MINUTE)),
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
  return entry?.purpose === purpose && !entry.codeHash && !entry.consumedAt && entry.expiresAt > new Date() ? entry : null
}

export async function findAccountCode(email: string, code: string, purpose: 'REGISTER' | 'RESET') {
  return prisma.$transaction(async (tx) => {
    await lockIdentity(tx, email)
    const entry = await tx.authToken.findFirst({
      where: { email, purpose, codeHash: { not: null }, consumedAt: null,
        expiresAt: { gt: new Date() }, failedAttempts: { lt: MAX_CODE_ATTEMPTS } },
      orderBy: { createdAt: 'desc' },
      include: { user: { select: { credentialVersion: true } } },
    })
    if (!entry?.codeHash) return null
    const expected = Buffer.from(entry.codeHash, 'hex')
    const supplied = Buffer.from(hashCode(entry.hash, code), 'hex')
    if (expected.length === supplied.length && timingSafeEqual(expected, supplied)) return entry
    await tx.authToken.update({ where: { hash: entry.hash }, data: { failedAttempts: { increment: 1 } } })
    return null
  })
}

type Verification = NonNullable<Awaited<ReturnType<typeof findAccountToken> | ReturnType<typeof findAccountCode>>>

export async function redeemAccountVerification(entry: Verification, password: string) {
  const { purpose, hash, email } = entry
  const invalid = entry.codeHash ? 'invalidCode' : 'invalidLink'
  const currentPassword = entry.user && 'password' in entry.user ? entry.user.password : undefined
  let newPassword: string | undefined
  if (purpose === 'LEGACY_VERIFY') {
    if (!await verifyPassword(password, currentPassword)) return { error: 'invalidCredentials' } as const
  } else {
    const error = await getNewPasswordError(password)
    if (error) return { error }
    newPassword = await hashPassword(password)
  }

  return prisma.$transaction(async (tx) => {
    await lockIdentity(tx, email)
    const now = new Date()
    const claimed = await tx.authToken.updateMany({
      where: { hash, purpose, consumedAt: null, expiresAt: { gt: now }, failedAttempts: { lt: MAX_CODE_ATTEMPTS } },
      data: { consumedAt: now },
    })
    if (!claimed.count) return { error: invalid } as const

    if (purpose === 'REGISTER') {
      if (await lookupIdentity(tx, email)) {
        await tx.authEmailJob.deleteMany({ where: { tokenHash: hash } })
        return { error: invalid } as const
      }
      await tx.user.create({
        data: { email, normalizedEmail: email, password: newPassword, emailVerified: now, role: 'USER' },
      })
    } else {
      const updated = await tx.user.updateMany({
        where: {
          id: entry.userId ?? '', normalizedEmail: email, credentialVersion: entry.user?.credentialVersion,
          ...(purpose === 'LEGACY_VERIFY'
            ? { emailVerified: null, role: 'USER' as const, password: currentPassword }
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
        return { error: invalid } as const
      }
    }

    await invalidate(tx, purpose, email, now)
    return { email, callbackPath: safeCallbackPath(entry.callbackPath) } as const
  })
}
