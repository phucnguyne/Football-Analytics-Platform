import { premierLeagueMatchWhere } from '@/lib/competition-seasons'
import { matchFormHistory, xgModelInfo } from '@/lib/xg-model'
import { NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import { buildStatsBombShotMap, readStatsBombEvents } from '@/lib/statsbomb'
import { fixtureFingerprint, isHistoricalEventMatch, readMatchCoverage, selectVerifiedShots } from '@app/database/src/match-coverage'
import { readPitchFinal } from '@app/database/src/pitch-api-live'

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const matchId = Number(id)

  if (!Number.isInteger(matchId) || matchId <= 0) {
    return NextResponse.json({ error: 'invalid match id' }, { status: 400 })
  }

  const match = await prisma.match.findUnique({
    where: { id: matchId, ...premierLeagueMatchWhere }, select: {
      id: true, status: true, rawData: true, utcDate: true, season: { select: { year: true } },
      pitchRefresh: { select: { fixtureKey: true, live: true, final: true } },
      score: { select: { homeTeamGoals: true, awayTeamGoals: true } },
      homeTeam: { select: { id: true, name: true } }, awayTeam: { select: { id: true, name: true } },
    },
  })
  if (!match) return NextResponse.json({ error: 'match not found' }, { status: 404 })
  const season = match.season?.year ?? null
  const saved = match.status === 'FINISHED' ? selectVerifiedShots(match) ?? readPitchFinal(match, match.pitchRefresh)?.shots : undefined
  if (saved?.values.length) {
    const pitchTotals = readMatchCoverage(match.rawData).pitchApiShotTotals
    return NextResponse.json({
      available: true, source: saved.source, matchId, season, form: null, xgModel: null,
      ownGoalsExcluded: saved.ownGoalsExcluded,
      pitchApiShotTotals: pitchTotals?.fingerprint === fixtureFingerprint(match) ? pitchTotals.values : undefined,
      shots: saved.values.map(({ xG, ...shot }) => ({
        ...shot, xG: null, providerXg: xG, usesForm: false, isGoal: shot.outcome === 'Goal',
      })),
    }, { headers: { 'Cache-Control': 'public, s-maxage=300' } })
  }
  const events = match.status === 'FINISHED' && isHistoricalEventMatch(match.rawData)
    ? await readStatsBombEvents(matchId, true) : []
  const shots = buildStatsBombShotMap(events, matchId)
  if (!shots.length) {
    const verifiedEvents = await prisma.matchEvent.findMany({
      where: {
        matchId, analyticsSource: 'REAL', type: { in: ['SHOT', 'GOAL', 'PENALTY_GOAL'] },
        x: { gte: 0, lte: 100 }, y: { gte: 0, lte: 100 },
      },
      select: {
        id: true, x: true, y: true, xG: true, minute: true, type: true, detail: true, team: true,
        player: { select: { id: true, name: true } },
        match: { select: { homeTeamId: true, awayTeamId: true } },
      },
      orderBy: [{ minute: 'asc' }, { id: 'asc' }],
    })
    const stored = verifiedEvents.flatMap(({ x, y, xG, type, team, match, minute, player, detail }) =>
      x === null || y === null ? [] : [{
        x, y, xG: null, providerXg: xG, usesForm: false, minute,
        outcome: type === 'SHOT' ? detail : 'Goal',
        teamId: team === 'HOME' ? match.homeTeamId : match.awayTeamId,
        player: player?.name ?? null, playerId: player?.id ?? null, isGoal: type !== 'SHOT',
      }],
    )
    return NextResponse.json({
      available: stored.length > 0, source: stored.length ? 'database' : 'unavailable',
      pendingFinal: match.status === 'FINISHED',
      shots: stored, matchId, season, form: null, xgModel: null,
    }, {
      headers: { 'Cache-Control': 'no-store' },
    })
  }

  return NextResponse.json(
    {
      available: true,
      shots,
      source: 'statsbomb-open-data',
      matchId,
      season,
      form: shots.some((shot) => shot.usesForm) ? matchFormHistory(matchId) : null,
      xgModel: shots.some((shot) => shot.xG !== null) ? xgModelInfo : null,
    },
    {
      headers: { 'Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=3600' },
    }
  )
}
