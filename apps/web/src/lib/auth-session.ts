import 'server-only'
import { createHash } from 'node:crypto'
import prisma from '@app/database/src/client'
import { getToken } from 'next-auth/jwt'
import type { NextRequest } from 'next/server'
import { emailVerificationRequired } from '@/lib/account/config'
import { env } from '@/lib/env'

export const secureSessionCookies = new URL(env.NEXTAUTH_URL).protocol === 'https:'

export function sessionKey(sid: string) {
  return createHash('sha256').update(sid).digest('hex')
}

export async function findActiveSession(sid?: string, userId?: string) {
  if (!sid || !userId) return null
  const active = await prisma.session.findUnique({
    where: { sessionToken: sessionKey(sid) },
    select: {
      id: true, expires: true,
      user: { select: { id: true, email: true, username: true, avatar: true, role: true,
        emailVerified: true, normalizedEmail: true } },
    },
  })
  if (!active || active.user.id !== userId || active.expires.getTime() <= Date.now() ||
      (emailVerificationRequired() && (!active.user.emailVerified || !active.user.normalizedEmail))) return null
  return active
}

export async function canOpenAdmin(request: NextRequest) {
  try {
    const token = await getToken({ req: request, secret: env.NEXTAUTH_SECRET, secureCookie: secureSessionCookies })
    return (await findActiveSession(token?.sid, token?.sub))?.user.role === 'ADMIN'
  } catch {
    return false
  }
}
