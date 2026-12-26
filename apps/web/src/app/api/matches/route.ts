import { logServerError } from '@/lib/server-logger'
import { getCompetition, premierLeagueMatchWhere } from '@/lib/competition-seasons'
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import { toMatchResponse } from '@/lib/db-helpers'
import { z } from 'zod'

const matchStatuses = [
  'SCHEDULED',
  'TIMED',
  'IN_PLAY',
  'PAUSED',
  'FINISHED',
  'POSTPONED',
  'CANCELLED',
  'SUSPENDED',
] as const

const matchStatusSchema = z.enum(matchStatuses)
const LIVE_SNAPSHOT_MS = 1000
const teamFields = { id: true, name: true, shortName: true, crest: true, founded: true, venue: true } as const

async function loadMatches(statuses: (typeof matchStatuses)[number][], includeRecentResults: boolean, liveFeed = false) {
  const matches = await prisma.match.findMany({
    where: includeRecentResults ? {
      ...premierLeagueMatchWhere,
      OR: [
        { status: { in: statuses } },
        { status: 'FINISHED', utcDate: { gte: new Date(Date.now() - 12 * 60 * 60_000) }, score: { isNot: null } },
      ],
    } : { ...premierLeagueMatchWhere, status: { in: statuses } },
    select: {
      id: true, utcDate: true, status: true, minute: true, matchday: true, stage: true, lastUpdated: true,
      leagueId: true, seasonId: true, homeTeamId: true, awayTeamId: true,
      winProbHome: true, winProbDraw: true, winProbAway: true, winProbKey: true,
      homeTeam: { select: teamFields },
      awayTeam: { select: teamFields },
      score: true,
      league: { select: { id: true, name: true, emblem: true } },
    },
    orderBy: { utcDate: 'asc' },
  })
  const feed = liveFeed ? await prisma.liveFeedState.findUnique({ where: { id: 1 } }) : undefined
  return {
    matches: matches.map(toMatchResponse),
    ...(liveFeed ? { providerCheckedAt: feed?.providerCheckedAt.toISOString() ?? null } : {}),
  }
}

let liveSnapshot: { createdAt: number; data: ReturnType<typeof loadMatches>; pending: boolean } | undefined

function sharedLiveSnapshot() {
  if (liveSnapshot && (liveSnapshot.pending || Date.now() - liveSnapshot.createdAt < LIVE_SNAPSHOT_MS)) {
    return liveSnapshot.data
  }
  const snapshot = { createdAt: Date.now(), data: loadMatches(['IN_PLAY', 'PAUSED'], true, true), pending: true }
  liveSnapshot = snapshot
  void snapshot.data.then(
    () => { snapshot.pending = false },
    () => { if (liveSnapshot === snapshot) liveSnapshot = undefined },
  )
  return snapshot.data
}

export async function GET(req: NextRequest) {
  const competition = req.nextUrl.searchParams.get('competition')
  if (competition !== null && !getCompetition(competition)) {
    return NextResponse.json({ error: 'Unsupported competition' }, { status: 404 })
  }
  const statusParam = req.nextUrl.searchParams.get('status') ?? 'IN_PLAY,PAUSED'
  const parsedStatuses = z.array(matchStatusSchema).safeParse(
    statusParam.split(',').map((status) => status.trim())
  )
  const includeRecentResults = req.nextUrl.searchParams.get('recentResults') === 'true'

  if (!parsedStatuses.success) {
    return NextResponse.json(
      { error: 'invalid match status', validStatuses: matchStatuses },
      { status: 400 }
    )
  }

  try {
    const { data: statuses } = parsedStatuses
    const isLiveFeed = includeRecentResults && statuses.length === 2 &&
      statuses.includes('IN_PLAY') && statuses.includes('PAUSED')
    const data = await (isLiveFeed ? sharedLiveSnapshot() : loadMatches(statuses, includeRecentResults))
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    logServerError('match_list_failed', { status: 500 })
    return NextResponse.json({ error: 'internal error' }, { status: 500 })
  }
}
