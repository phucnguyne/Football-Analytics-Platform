import { premierLeagueMatchWhere } from '@/lib/competition-seasons'
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import { getUserId } from '@/lib/auth'
import { isEntityId, type PredictionHistoryPage } from '@/lib/dashboard'
import { predictionMatchSelect, predictionSelect, toPredictionHistoryItem } from '@/lib/personal-predictions'

const limit = 20
const headers = { 'Cache-Control': 'private, no-store' }
const json = (body: object, status = 200) => NextResponse.json(body, { status, headers })

export async function GET(request: NextRequest) {
  const userId = await getUserId()
  if (!userId) return json({ error: 'unauthorized' }, 401)
  const view = request.nextUrl.searchParams.get('view') ?? 'predictions'
  const after = request.nextUrl.searchParams.get('after')
  if (view !== 'predictions' && view !== 'stars') return json({ error: 'invalid view' }, 400)
  if (after !== null && (view === 'stars' ? !isEntityId(Number(after)) || !/^\d+$/.test(after) : !/^[\w-]{1,64}$/.test(after))) {
    return json({ error: 'invalid cursor' }, 400)
  }

  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { stars: true } })
    if (!user) return json({ error: 'unauthorized' }, 401)
    if (view === 'stars') {
      const rows = await tx.starTransaction.findMany({
        where: { userId, ...(after ? { id: { lt: Number(after) } } : {}) },
        select: { id: true, kind: true, amount: true, occurredAt: true, prediction: {
          select: { match: { select: { id: true, utcDate: true, homeTeam: { select: { name: true } }, awayTeam: { select: { name: true } } } } },
        } },
        orderBy: { id: 'desc' }, take: limit + 1,
      })
      const page = rows.slice(0, limit)
      const data: PredictionHistoryPage = {
        view, stars: user.stars, nextCursor: rows.length > limit ? String(page[limit - 1].id) : null,
        entries: page.map(({ prediction, occurredAt, ...row }) => ({
          ...row, occurredAt: occurredAt?.toISOString() ?? null,
          match: prediction ? { ...prediction.match, utcDate: prediction.match.utcDate.toISOString() } : null,
        })),
      }
      return json(data)
    }

    const cursor = after ? await tx.prediction.findFirst({ where: { id: after, userId, match: premierLeagueMatchWhere }, select: { id: true, createdAt: true } }) : null
    if (after && !cursor) return json({ error: 'invalid cursor' }, 400)
    const rows = await tx.prediction.findMany({
      where: { userId, match: premierLeagueMatchWhere, ...(cursor ? { OR: [
        { createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } },
      ] } : {}) },
      select: { ...predictionSelect, match: { select: predictionMatchSelect } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit + 1,
    })
    const page = rows.slice(0, limit)
    const data: PredictionHistoryPage = {
      view, stars: user.stars, nextCursor: rows.length > limit ? page[limit - 1].id : null,
      entries: page.map(toPredictionHistoryItem),
    }
    return json(data)
  }, { isolationLevel: 'RepeatableRead' })
}
