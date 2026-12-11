import { NextRequest, NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import { hasMatchStats, isHistoricalEventMatch, readVerifiedMatchCards, readVerifiedMatchStatistics } from '@app/database/src/match-coverage'
import { loadStatsBombCoverage } from '@/lib/statsbomb-match-coverage'
import { getVerifiedArchiveStatistics } from '@/lib/football-data-uk'
import type { MatchStatistics } from '@/types/football-data'

/** Weight of each event type when building the momentum curve */
const EVENT_WEIGHT: Record<string, number> = {
  GOAL: 10,
  PENALTY_GOAL: 10,
  OWN_GOAL: -8,    // negative for the scoring team's side
  SHOT: 3,
  YELLOW_CARD: -1,
  RED_CARD: -4,
  PENALTY_MISSED: -2,
}

/** Bucket events into 5-minute windows and compute a cumulative momentum value. */
function buildMomentum(
  events: { minute: number; type: string; team: string }[],
  totalMinutes: number
): { minute: number; value: number }[] {
  // Only include events up to the last known minute (or 90 min)
  const maxMinute = Math.min(Math.max(totalMinutes, 45), 120)
  const BUCKET = 5
  const buckets: Record<number, number> = {}

  for (let m = BUCKET; m <= maxMinute; m += BUCKET) {
    buckets[m] = 0
  }

  for (const ev of events) {
    const bucket = Math.ceil(ev.minute / BUCKET) * BUCKET
    const clampedBucket = Math.min(bucket, maxMinute)
    const w = EVENT_WEIGHT[ev.type] ?? 0
    if (w === 0) continue
    // HOME positive, AWAY negative
    buckets[clampedBucket] = (buckets[clampedBucket] ?? 0) + (ev.team === 'HOME' ? w : -w)
  }

  // Smooth with a rolling cumulative approach
  let cumulative = 0
  return Object.keys(buckets)
    .map(Number)
    .sort((a, b) => a - b)
    .map((minute) => {
      // Decay cumulative toward 0 each bucket then add new weight
      cumulative = Math.round(cumulative * 0.6 + buckets[minute] * 15)
      // Clamp to [-100, 100]
      cumulative = Math.max(-100, Math.min(100, cumulative))
      return { minute, value: cumulative }
    })
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params

  try {
    const matchId = Number(id)
    if (!Number.isInteger(matchId) || matchId <= 0) {
      return NextResponse.json({ error: 'invalid match id' }, { status: 400 })
    }

    const match = await prisma.match.findUnique({
      where: { id: matchId },
      select: {
        status: true, utcDate: true, minute: true, rawData: true,
        id: true,
        league: { select: { name: true } },
        season: { select: { year: true, isCurrent: true } },
        homeTeam: { select: { id: true, name: true, shortName: true } },
        awayTeam: { select: { id: true, name: true, shortName: true } },
        score: { select: { homeTeamGoals: true, awayTeamGoals: true } },
        statistics: true,
        events: {
          select: { minute: true, type: true, team: true, analyticsSource: true },
          orderBy: { minute: 'asc' },
        },
      },
    })

    if (!match) {
      return NextResponse.json({ error: 'Match not found' }, { status: 404 })
    }

    const home = match.statistics.find((stat) => stat.team === 'HOME')
    const away = match.statistics.find((stat) => stat.team === 'AWAY')
    const storedStats: MatchStatistics = {
      possession: { home: home?.possession ?? null, away: away?.possession ?? null },
      shots: { home: home?.shots ?? null, away: away?.shots ?? null },
      shotsOnTarget: { home: home?.shotsOnTarget ?? null, away: away?.shotsOnTarget ?? null },
      corners: { home: home?.corners ?? null, away: away?.corners ?? null },
      fouls: { home: home?.fouls ?? null, away: away?.fouls ?? null },
      yellowCards: { home: home?.yellowCards ?? null, away: away?.yellowCards ?? null },
      redCards: { home: home?.redCards ?? null, away: away?.redCards ?? null },
    }

    const saved = readVerifiedMatchStatistics(match.rawData)
    const historical = match.status === 'FINISHED' && isHistoricalEventMatch(match.rawData)
    const statsBomb = historical && !saved && !hasMatchStats(storedStats)
      ? (await loadStatsBombCoverage(match)).statistics : undefined
    const archive = match.status === 'FINISHED' && match.season && !saved && !statsBomb && !hasMatchStats(storedStats)
      ? await getVerifiedArchiveStatistics(match, match.league, match.season).catch(() => undefined) : undefined
    const baseStats = saved?.values ?? statsBomb?.values ?? archive ?? storedStats
    const cards = readVerifiedMatchCards(match.rawData)
    const stats = {
      ...baseStats,
      yellowCards: cards?.values.yellowCards ?? baseStats.yellowCards ?? storedStats.yellowCards,
      redCards: cards?.values.redCards ?? baseStats.redCards ?? storedStats.redCards,
    }
    const source = saved?.source ?? statsBomb?.source ?? (archive ? 'football-data.co.uk' : 'database')

    // Determine the last event minute to know how far the match ran
    const verifiedEvents = match.events.filter((event) => event.analyticsSource === 'REAL')
    const momentumEvents = (verifiedEvents.length ? verifiedEvents : match.events.filter((event) =>
      event.analyticsSource === null && event.type !== 'SHOT',
    )).filter((event) => Object.prototype.hasOwnProperty.call(EVENT_WEIGHT, event.type))
    const lastEventMinute = Math.max(
      match.minute ?? 0,
      momentumEvents.at(-1)?.minute ?? 0,
      match.status === 'FINISHED' ? 90 : 0,
    )

    const momentum =
      momentumEvents.length > 0
        ? buildMomentum(momentumEvents, lastEventMinute)
        : []

    return NextResponse.json({
      ...stats,
      available: hasMatchStats(stats),
      source: hasMatchStats(stats) ? source : 'unavailable',
      ...(cards && cards.source !== source && { cardSource: cards.source }),
      momentum,
      momentumProvenance: momentumEvents.length ? 'real' : 'unavailable',
    })
  } catch (error) {
    console.error('Error fetching match statistics:', error)
    return NextResponse.json({ error: 'internal error' }, { status: 500 })
  }
}
