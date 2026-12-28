import { logServerError } from '@/lib/server-logger'
import { premierLeagueMatchWhere } from '@/lib/competition-seasons'
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import { fixtureFingerprint, hasMatchStats, isHistoricalEventMatch, readCorroboratedShotTotals, readMatchCoverage, readVerifiedMatchCards, readVerifiedMatchStatistics, selectVerifiedShots, type CoverageEvent } from '@app/database/src/match-coverage'
import { loadStatsBombCoverage } from '@/lib/statsbomb-match-coverage'
import { getVerifiedArchiveStatistics } from '@/lib/football-data-uk'
import { readPitchFinal, readPitchLive } from '@app/database/src/pitch-api-live'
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

type MomentumEvent = { minute: number; type: string; team: 'HOME' | 'AWAY' }

function timelineMomentum(events: CoverageEvent[], homeTeamId: number, awayTeamId: number): MomentumEvent[] {
  return events.flatMap((event): MomentumEvent[] => {
    const team = event.team?.id === homeTeamId ? 'HOME' : event.team?.id === awayTeamId ? 'AWAY' : null
    if (!team || !Number.isInteger(event.minute) || event.minute < 0) return []
    // Saved goals name the team credited on the scoreboard, including own goals.
    if (event.eventType === 'goal') return [{ minute: event.minute, type: 'GOAL', team }]
    if (event.eventType === 'booking' && (event.card === 'YELLOW_CARD' || event.card === 'RED_CARD')) {
      return [{ minute: event.minute, type: event.card, team }]
    }
    return []
  })
}

/** Bucket events into 5-minute windows and compute a cumulative momentum value. */
function buildMomentum(
  events: MomentumEvent[],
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
    const bucket = Math.max(BUCKET, Math.ceil(ev.minute / BUCKET) * BUCKET)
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
      where: { id: matchId, ...premierLeagueMatchWhere },
      select: {
        status: true, utcDate: true, minute: true, rawData: true,
        id: true, pitchRefresh: { select: { fixtureKey: true, live: true, final: true } },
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
    const historicalCoverage = historical && !saved && !hasMatchStats(storedStats)
      ? await loadStatsBombCoverage(match) : undefined
    const statsBomb = historicalCoverage?.statistics
    const archive = match.status === 'FINISHED' && match.season && !saved && !statsBomb && !hasMatchStats(storedStats)
      ? await getVerifiedArchiveStatistics(match, match.league, match.season).catch(() => undefined) : undefined
    const live = match.status === 'IN_PLAY' || match.status === 'PAUSED' ? readPitchLive(match, match.pitchRefresh) : undefined
    const liveStats = live?.statistics
    const baseStats = saved?.values ?? statsBomb?.values ?? archive ?? storedStats
    const cards = readVerifiedMatchCards(match.rawData)
    const source = saved?.source ?? statsBomb?.source ?? (archive ? 'football-data.co.uk' : 'database')
    const shotTotals = readMatchCoverage(match.rawData).pitchApiShotTotals
    const pitchTotals = match.status === 'FINISHED' && shotTotals && shotTotals.fingerprint === fixtureFingerprint(match) &&
      shotTotals.values.home != null && shotTotals.values.away != null ? shotTotals.values : undefined
    const final = readPitchFinal(match, match.pitchRefresh)
    const selectedShots = pitchTotals ? (selectVerifiedShots(match) ?? final?.shots)?.values : undefined
    const matchesShotMap = !!selectedShots && selectedShots.filter(shot => shot.teamId === match.homeTeam.id).length === pitchTotals?.home &&
      selectedShots.filter(shot => shot.teamId === match.awayTeam.id).length === pitchTotals?.away
    const missingTotal = baseStats.shots?.home == null || baseStats.shots.away == null
    const different = baseStats.shots?.home !== pitchTotals?.home || baseStats.shots?.away !== pitchTotals?.away
    const usePitchTotals = !!pitchTotals && (missingTotal || (matchesShotMap && different))
    const report = match.status === 'FINISHED' ? readCorroboratedShotTotals(match) : undefined
    const reconciledTotal = report?.values ?? (usePitchTotals ? pitchTotals : undefined)
    const reconciledSource = report?.source ?? (usePitchTotals ? 'pitch-api' : undefined)
    const changedTotal = reconciledTotal && (baseStats.shots?.home !== reconciledTotal.home || baseStats.shots?.away !== reconciledTotal.away)
    const stats = {
      ...baseStats,
      ...liveStats,
      ...(reconciledTotal && { shots: reconciledTotal }),
      yellowCards: cards?.values.yellowCards ?? baseStats.yellowCards ?? storedStats.yellowCards,
      redCards: cards?.values.redCards ?? baseStats.redCards ?? storedStats.redCards,
    }

    const weightedEvents = match.events.filter((event) => Object.hasOwn(EVENT_WEIGHT, event.type))
    const verifiedEvents = weightedEvents.filter((event) => event.analyticsSource === 'REAL')
    const storedEvents = verifiedEvents.length ? verifiedEvents : weightedEvents.filter((event) =>
      event.analyticsSource === null && event.type !== 'SHOT',
    )
    // Use one feed so an imported goal or card already in the event table is never counted twice.
    const timeline = live?.events.length ? live.events : match.status === 'FINISHED' && !storedEvents.length
      ? readMatchCoverage(match.rawData).events?.values ?? final?.events ?? historicalCoverage?.events?.values : undefined
    const momentumEvents = timeline ? timelineMomentum(timeline, match.homeTeam.id, match.awayTeam.id) : storedEvents
    const lastEventMinute = Math.max(
      match.minute ?? 0,
      momentumEvents.reduce((latest, event) => Math.max(latest, event.minute), 0),
      match.status === 'FINISHED' ? 90 : 0,
    )

    const momentum =
      momentumEvents.length > 0
        ? buildMomentum(momentumEvents, lastEventMinute)
        : []

    return NextResponse.json({
      ...stats,
      available: hasMatchStats(stats),
      source: hasMatchStats(stats) ? hasMatchStats(baseStats) ? source : 'pitch-api' : 'unavailable',
      ...(cards && cards.source !== source && { cardSource: cards.source }),
      ...((liveStats?.shots || reconciledSource) && { shotSource: liveStats?.shots ? 'pitch-api' : reconciledSource }),
      ...(liveStats?.shotsOnTarget && { shotsOnTargetSource: 'pitch-api' }),
      ...(report && { shotSourceUrl: report.url }),
      ...(changedTotal && !missingTotal && { alternativeShotTotals: { source, ...baseStats.shots } }),
      momentum,
      momentumProvenance: momentumEvents.length ? 'real' : 'unavailable',
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    logServerError('match_statistics_failed', { status: 500 })
    return NextResponse.json({ error: 'internal error' }, { status: 500 })
  }
}
