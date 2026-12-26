import { z } from 'zod'
import prisma from '@app/database/src/client'
import { verifyAdminCode } from '@app/database/src/admin-totp'
import { getCurrentSession } from '@/lib/auth'
import { adminJson } from '@/lib/admin-response'
import { adminSessionWhere } from '@/lib/admin-mfa'
import { reserveAccountAttempt } from '@/lib/login-rate-limit'
import { logServerError } from '@/lib/server-logger'
import { readSmallJson, RequestBodyTooLarge } from '@/lib/read-small-json'

const codeSchema = z.object({ code: z.string().regex(/^\d{6}$/) }).strict()

export async function POST(request: Request) {
  try {
    const session = await getCurrentSession()
    if (session?.user.role !== 'ADMIN') return adminJson({ error: 'Not found' }, 404)
    const parsed = codeSchema.safeParse(await readSmallJson(request, 128))
    if (!parsed.success) return adminJson({ error: 'Invalid code' }, 400)

    const attempt = await reserveAccountAttempt('admin-mfa', session.user.id, Object.fromEntries(request.headers))
    if (!attempt) return adminJson({ error: 'Too many attempts' }, 429)

    const verified = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'admin:accounts'}, 0))`
      const now = new Date()
      const where = adminSessionWhere(session.sessionId, session.user.id, now)
      const active = await tx.session.findFirst({ where, select: { expires: true } })
      const factor = await tx.adminMfa.findUnique({ where: { userId: session.user.id } })
      if (!active || !factor) return null

      const step = verifyAdminCode(factor.userId, factor.encryptedSecret, parsed.data.code, factor.lastAcceptedStep)
      if (step == null) return null
      const used = await tx.adminMfa.updateMany({ where: { userId: factor.userId, lastAcceptedStep: { lt: step } }, data: { lastAcceptedStep: step } })
      if (!used.count) return null

      const expiresAt = new Date(Math.min(+active.expires, +now + 5 * 60_000))
      const unlocked = await tx.session.updateMany({ where, data: { adminVerifiedUntil: expiresAt } })
      return unlocked.count ? expiresAt : null
    })
    return verified ? adminJson({ expiresAt: verified.toISOString() }) : adminJson({ error: 'Invalid or already used code' }, 403)
  } catch (error) {
    if (error instanceof RequestBodyTooLarge) return adminJson({ error: 'Request too large' }, 413)
    if (error instanceof SyntaxError) return adminJson({ error: 'Invalid code' }, 400)
    logServerError('admin_mfa_failed', { reason: error instanceof Error ? error.name : 'UnknownError' })
    return adminJson({ error: 'Service unavailable' }, 503)
  }
}
