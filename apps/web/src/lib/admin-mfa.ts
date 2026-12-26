import 'server-only'
import prisma from '@app/database/src/client'

export function adminSessionWhere(sessionId: string, userId: string, now = new Date()) {
  return {
    id: sessionId, userId, expires: { gt: now },
    user: { role: 'ADMIN' as const, emailVerified: { not: null }, adminMfa: { isNot: null } },
  }
}

export async function getAdminMfaSession(sessionId: string, userId: string) {
  const session = await prisma.session.findFirst({ where: adminSessionWhere(sessionId, userId),
    select: { adminVerifiedUntil: true, expires: true } })
  if (!session) return null
  const expiresAt = session.adminVerifiedUntil ? Math.min(+session.adminVerifiedUntil, +session.expires) : 0
  return { verifiedUntil: expiresAt > Date.now() ? expiresAt : null }
}

export async function hasAdminMfa(sessionId: string, userId: string) {
  const session = await getAdminMfaSession(sessionId, userId)
  return !!session?.verifiedUntil
}
