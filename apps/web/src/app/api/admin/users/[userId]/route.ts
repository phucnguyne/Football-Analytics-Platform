import { z } from 'zod'
import prisma from '@app/database/src/client'
import { adminRoles, MAX_STAR_BALANCE, starActions } from '@/lib/admin'
import { adminHeaders, adminJson, adminResponse } from '@/lib/admin-response'
import { adminSessionWhere } from '@/lib/admin-mfa'
import { readSmallJson, RequestBodyTooLarge } from '@/lib/read-small-json'

const userIdSchema = z.string().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/)
const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('role'), role: z.enum(adminRoles), expectedRole: z.enum(adminRoles) }),
  z.object({ action: z.literal('revoke-sessions') }),
  z.object({ action: z.enum(starActions), amount: z.number().int().min(1).max(MAX_STAR_BALANCE), requestId: z.string().uuid() }).strict(),
])

export async function PATCH(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  return adminResponse(async (session) => {
    const { userId } = await params
    let body: unknown
    try { body = await readSmallJson(request, 1024) } catch (error) {
      return adminJson({ error: 'Invalid action' }, error instanceof RequestBodyTooLarge ? 413 : 400)
    }
    const parsed = actionSchema.safeParse(body)
    if (!parsed.success || !userIdSchema.safeParse(userId).success) return adminJson({ error: 'Invalid action' }, 400)
    const change = parsed.data
    if (userId === session.user.id && !('amount' in change)) return adminJson({ error: 'Cannot manage your own account here' }, 409)

    const result = await prisma.$transaction(async (tx) => {
      // Serialize account administration so two admins cannot revoke each other's authority.
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'admin:accounts'}, 0))`
      const now = new Date()
      const actor = await tx.session.findFirst({
        where: { ...adminSessionWhere(session.sessionId, session.user.id, now), adminVerifiedUntil: { gt: now } },
        select: { id: true },
      })
      if (!actor) return { status: 403, error: 'Authenticator verification required' }

      const [target] = await tx.$queryRaw<{ role: 'USER' | 'ADMIN'; stars: number }[]>`
        SELECT role, stars FROM public.users WHERE id = ${userId} FOR UPDATE
      `
      if (!target) return { status: 404, error: 'Account not found' }
      if ('amount' in change) {
        const amount = change.action === 'grant-stars' ? change.amount : -change.amount
        const data = { id: change.requestId, amount, adminId: session.user.id, userId }
        const previous = await tx.starGrant.findUnique({ where: { id: data.id } })
        if (previous) {
          if (previous.userId !== userId || previous.amount !== amount || previous.adminId !== data.adminId) {
            return { status: 409, error: 'Star adjustment request already used' }
          }
          return { status: 204 }
        }

        const stars = target.stars + amount
        if (stars > MAX_STAR_BALANCE) return { status: 409, error: 'Star balance limit exceeded' }
        if (stars < 0) return { status: 409, error: 'Insufficient Stars to revoke' }
        await tx.starGrant.create({ data })
        await tx.user.update({ where: { id: userId }, data: { stars } })
        return { status: 204 }
      }
      if (change.action === 'role') {
        if (target.role !== change.expectedRole) return { status: 409, error: 'Account role changed' }
        if (target.role === change.role) return { status: 204, revoked: 0 }
        await tx.user.update({ where: { id: userId }, data: { role: change.role } })
      }

      const { count } = await tx.session.deleteMany({ where: { userId } })
      return { status: 204, revoked: count }
    })
    if (result.error) return adminJson({ error: result.error }, result.status)
    console.info(JSON.stringify({ event: 'admin_account_action', actorId: session.user.id, userId, ...change,
      revokedSessions: result.revoked }))
    return new Response(null, { status: 204, headers: adminHeaders })
  })
}
