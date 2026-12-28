import { premierLeagueMatchWhere, premierLeagueWhere } from '@/lib/competition-seasons'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import prisma from '@app/database/src/client'
import { getUserId } from '@/lib/auth'
import { isEntityId, predictionChoices } from '@/lib/dashboard'
import { predictionMatchSelect, predictionSelect, toPredictionPick } from '@/lib/personal-predictions'
import { reserveRequestBudget } from '@/lib/request-budget'

type Context = { params: Promise<{ matchId: string }> }
const goals = z.number().int().min(0).max(99)
const stake = z.union([z.literal(0), z.literal(1)]).default(1)
const choiceSchema = z.union([
  z.object({ mode: z.literal('RESULT').default('RESULT'), prediction: z.enum(predictionChoices), stake }).strict(),
  z.object({ mode: z.literal('SCORE'), homeGoals: goals, awayGoals: goals, stake }).strict(),
])
const headers = { 'Cache-Control': 'private, no-store' }

export async function GET(_request: Request, { params }: Context) {
  const userId = await getUserId()
  if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const matchId = Number((await params).matchId)
  if (!isEntityId(matchId)) return NextResponse.json({ error: 'invalid match id' }, { status: 400 })
  const [rows, user] = await Promise.all([
    prisma.prediction.findMany({ where: { userId, matchId, match: premierLeagueMatchWhere }, select: { ...predictionSelect, match: { select: predictionMatchSelect } } }),
    prisma.user.findUnique({ where: { id: userId }, select: { stars: true } }),
  ])
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers })
  const picks = rows.map((row) => toPredictionPick(row, row.match))
  return NextResponse.json({ picks, stars: user.stars, prediction: picks.find(({ mode }) => mode === 'RESULT')?.prediction ?? null }, { headers })
}

export async function PUT(request: Request, { params }: Context) {
  const userId = await getUserId()
  if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const matchId = Number((await params).matchId)
  if (!isEntityId(matchId)) return NextResponse.json({ error: 'invalid match id' }, { status: 400 })

  const body = choiceSchema.safeParse(await request.json().catch(() => null))
  if (!body.success) return NextResponse.json({ error: 'invalid prediction' }, { status: 400 })
  const allowed = await reserveRequestBudget(`prediction-write:${userId}`, 30, 60).catch(() => null)
  if (!allowed) {
    return NextResponse.json({ error: allowed === null ? 'unavailable' : 'rateLimited' }, {
      status: allowed === null ? 503 : 429, headers: { ...headers, 'Retry-After': '60' },
    })
  }

  const selection = body.data
  const { mode, stake: placedStake } = selection
  const homeGoals = selection.mode === 'SCORE' ? selection.homeGoals : null
  const awayGoals = selection.mode === 'SCORE' ? selection.awayGoals : null
  const prediction = selection.mode === 'RESULT' ? selection.prediction
    : selection.homeGoals > selection.awayGoals ? 'HOME_WIN'
    : selection.homeGoals < selection.awayGoals ? 'AWAY_WIN' : 'DRAW'

  const result = await prisma.$transaction(async (tx) => {
    // Match first, then wallet. The result writer takes the same lock order.
    const [match] = await tx.$queryRaw<{ eligible: boolean; utcDate: Date }[]>`
      SELECT status IN ('SCHEDULED', 'TIMED') AS eligible, "utcDate"
      FROM matches WHERE id = ${matchId}
        AND "leagueId" IN (SELECT id FROM leagues WHERE name = ${premierLeagueWhere.name}) FOR SHARE
    `
    if (!match?.eligible) return { error: 'closed', status: 409 } as const
    const [user] = await tx.$queryRaw<{ stars: number }[]>`
      SELECT stars FROM users WHERE id = ${userId} FOR UPDATE
    `
    if (!user) return { error: 'unauthorized', status: 401 } as const
    const where = { userId_matchId_mode: { userId, matchId, mode } }
    const previous = await tx.prediction.findUnique({ where, select: predictionSelect })
    if (previous && (previous.stake || previous.lockedAt)) {
      if (previous.prediction !== prediction || previous.homeGoals !== homeGoals || previous.awayGoals !== awayGoals || previous.stake !== placedStake) {
        return { error: 'alreadyPlaced', status: 409 } as const
      }
      return { pick: toPredictionPick(previous), stars: user.stars }
    }
    const [clock] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`
    if (match.utcDate <= clock.now) return { error: 'closed', status: 409 } as const
    if (user.stars < placedStake) return { error: 'insufficientStars', status: 409 } as const

    const data = { prediction, homeGoals, awayGoals, stake: placedStake, correct: null, payout: null,
      createdAt: clock.now, lockedAt: clock.now, settledAt: null }
    const pick = await tx.prediction.upsert({
      where, create: { ...data, userId, matchId, mode, confidence: 0 }, update: data, select: predictionSelect,
    })
    if (placedStake) await tx.user.update({ where: { id: userId }, data: { stars: { decrement: placedStake } } })
    return { pick: toPredictionPick(pick), stars: user.stars - placedStake }
  })
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status, headers })
  return NextResponse.json({ ...result, prediction: result.pick.prediction }, { headers })
}
