import type { NextRequest } from 'next/server'
import { z } from 'zod'
import prisma from '@app/database/src/client'
import { adminRoles } from '@/lib/admin'
import { adminJson, adminResponse } from '@/lib/admin-response'

const pageSize = 20
const options = z.object({
  view: z.enum(['overview', 'users', 'comments']).default('overview'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  q: z.string().trim().max(100).default(''),
  role: z.enum(adminRoles).optional(),
})

export async function GET(request: NextRequest) {
  return adminResponse(async () => {
    const parsed = options.safeParse(Object.fromEntries(request.nextUrl.searchParams))
    if (!parsed.success) return adminJson({ error: 'Invalid filters' }, 400)
    const { view, page, q, role } = parsed.data
    const now = new Date()
    const active = { expires: { gt: now } }
    const paging = { skip: (page - 1) * pageSize, take: pageSize + 1 }
    const contains = { contains: q.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const }

    if (view === 'users') {
      const records = await prisma.user.findMany({
        ...paging,
        where: { role, ...(q ? { OR: [{ username: contains }, { email: contains }] } : {}) },
        select: {
          id: true, email: true, username: true, role: true, emailVerified: true, createdAt: true, stars: true,
          _count: { select: { sessions: { where: active } } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      })
      return adminJson({
        rows: records.slice(0, pageSize).map(({ emailVerified, _count, ...user }) => ({
          ...user, verified: Boolean(emailVerified), activeSessions: _count.sessions,
        })),
        hasMore: records.length > pageSize,
      })
    }

    if (view === 'comments') {
      const records = await prisma.matchComment.findMany({
        ...paging,
        where: q ? { OR: [
          { body: contains },
          { user: { username: contains } },
          { match: { homeTeam: { name: contains } } },
          { match: { awayTeam: { name: contains } } },
        ] } : undefined,
        orderBy: { id: 'desc' },
        select: {
          id: true, matchId: true, body: true, createdAt: true,
          user: { select: { username: true } },
          match: { select: { homeTeam: { select: { name: true } }, awayTeam: { select: { name: true } } } },
        },
      })
      return adminJson({
        rows: records.slice(0, pageSize).map(({ user, match, ...item }) => ({
          ...item, author: user.username, home: match.homeTeam.name, away: match.awayTeam.name,
        })),
        hasMore: records.length > pageSize,
      })
    }

    const subscription = { session: active }
    const pending = { subscription, sentAt: null, createdAt: { gte: new Date(now.getTime() - 10 * 60_000) } }
    const [accounts, verifiedAccounts, activeSessions, comments, pushSubscriptions, pushPending, pushWithRetries, live] =
      await Promise.all([
        prisma.user.count(),
        prisma.user.count({ where: { emailVerified: { not: null } } }),
        prisma.session.count({ where: active }),
        prisma.matchComment.count(),
        prisma.pushSubscription.count({ where: subscription }),
        prisma.pushDelivery.count({ where: pending }),
        prisma.pushDelivery.count({ where: { ...pending, attempts: { gt: 0 } } }),
        prisma.liveFeedState.findUnique({ where: { id: 1 }, select: { providerCheckedAt: true } }),
      ])
    return adminJson({
      accounts, verifiedAccounts, activeSessions, comments, pushSubscriptions, pushPending, pushWithRetries,
      liveCheckedAt: live?.providerCheckedAt.toISOString() ?? null,
    })
  })
}
