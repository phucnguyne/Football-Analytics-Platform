import { NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import { buildStatsBombHeatmap, buildStatsBombShotMap, readStatsBombEvents } from '@/lib/statsbomb'
import { isHistoricalEventMatch } from '@app/database/src/match-coverage'
import { statsBombCoverage } from '@/lib/statsbomb-match-coverage'
import { playerIdForPitchApiReference } from '@/lib/player-identity'
import { premierLeagueMatchWhere, premierLeaguePlayerWhere } from '@/lib/competition-seasons'

const cache = { headers: { 'Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=3600' } }

export async function GET(request: Request, { params }: { params: Promise<{ playerId: string }> }) {
  const reference = (await params).playerId
  let playerId = Number(reference)
  if (/^p_[A-Za-z0-9]+$/.test(reference)) {
    const resolved = await playerIdForPitchApiReference(reference)
    if (resolved === null) return NextResponse.json({ error: 'player not found' }, { status: 404 })
    playerId = resolved
  }
  if (!Number.isSafeInteger(playerId) || playerId <= 0) {
    return NextResponse.json({ error: 'invalid id' }, { status: 400 })
  }
  const shots = new URL(request.url).searchParams.get('view') === 'shots'
  const sources = shots ? ['UNDERSTAT_SHOTS', 'SOCCER_DATA_SHOTS'] as const
    : ['WYSCOUT_OPEN_DATA', 'SOCCER_DATA_TOUCHES', 'PITCH_API_ACTIONS'] as const
  const latest = await prisma.playerPitchPoint.findFirst({
    where: { playerId, player: premierLeaguePlayerWhere, source: { in: [...sources] } },
    orderBy: [{ season: 'desc' }, { date: 'desc' }, { source: 'desc' }],
    select: { season: true, source: true },
  })
  if (latest) {
    const entries = await prisma.playerPitchPoint.findMany({
      where: { playerId, player: premierLeaguePlayerWhere, source: { in: [...sources] }, season: latest.season },
      orderBy: [{ date: 'desc' }, { source: 'asc' }, { externalId: 'asc' }],
      select: { x: true, y: true, xG: true, count: true, externalMatchId: true, source: true },
    })
    const matchSets = new Map<string, Set<string>>()
    for (const entry of entries) {
      const matches = matchSets.get(entry.source) ?? new Set()
      matches.add(entry.externalMatchId)
      matchSets.set(entry.source, matches)
    }
    let primary = latest.source
    const pitchMatches = matchSets.get('PITCH_API_ACTIONS')?.size ?? 0
    if (!shots && pitchMatches) {
      const previous = entries.find(entry => entry.source !== 'PITCH_API_ACTIONS')?.source
      primary = previous && (matchSets.get(previous)?.size ?? 0) > pitchMatches ? previous : 'PITCH_API_ACTIONS'
    }
    const byMatch = new Map<string, Map<string, typeof entries>>()
    for (const entry of entries) {
      if (!shots && entry.source !== primary) continue
      const providers = byMatch.get(entry.externalMatchId) ?? new Map()
      const points = providers.get(entry.source) ?? []
      points.push(entry)
      providers.set(entry.source, points)
      byMatch.set(entry.externalMatchId, providers)
    }
    // Both verified shot imports use the local fixture ID. Keep the most complete
    // provider's points per fixture so a shot appears only once in the season map.
    const points = [...byMatch.values()].flatMap((providers) =>
      [...providers.values()].sort((a, b) => b.length - a.length)[0] ?? [])
    const pointSources = new Set(points.map((point) => point.source))
    let mapPoints: { x: number; y: number; xG: number | null; intensity: number; count?: number }[] =
      points.map(({ x, y, xG }) => ({ x, y, xG, intensity: 1 }))
    if (!shots && primary === 'PITCH_API_ACTIONS') {
      const cells = new Map<string, { x: number; y: number; count: number }>()
      for (const { x, y, count } of points) {
        const key = `${x}:${y}`
        cells.set(key, { x, y, count: (cells.get(key)?.count ?? 0) + count })
      }
      const peak = Math.max(1, ...[...cells.values()].map(cell => cell.count))
      mapPoints = [...cells.values()].map(cell => ({ ...cell, xG: null, intensity: cell.count / peak }))
    }
    return NextResponse.json({
      available: points.length > 0,
      points: mapPoints,
      source: pointSources.size > 1 ? 'verified-shot-sources' : {
        UNDERSTAT_SHOTS: 'understat-shots', WYSCOUT_OPEN_DATA: 'wyscout-open-data',
        SOCCER_DATA_SHOTS: 'soccer-data-shots', SOCCER_DATA_TOUCHES: 'soccer-data-touches',
        PITCH_API_ACTIONS: 'pitch-api-actions',
      }[points[0]?.source ?? latest.source],
      season: latest.season, matchCount: byMatch.size,
    }, { headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' } })
  }
  if (shots) {
    const events = await prisma.matchEvent.findMany({
      where: {
        playerId, analyticsSource: 'REAL', match: { ...premierLeagueMatchWhere, status: 'FINISHED' },
        type: { in: ['SHOT', 'GOAL', 'PENALTY_GOAL'] }, x: { gte: 0, lte: 100 }, y: { gte: 0, lte: 100 },
      },
      select: { matchId: true, x: true, y: true, xG: true, match: { select: { seasonId: true, season: { select: { year: true } } } } },
      orderBy: [{ match: { utcDate: 'desc' } }, { id: 'asc' }],
    })
    if (events.length) {
      const seasonId = events[0].match.seasonId
      const selected = events.filter(({ match }) => match.seasonId === seasonId)
      return NextResponse.json({
        available: true, points: selected.map(({ x, y, xG }) => ({ x, y, xG, intensity: 1 })),
        source: 'recorded-events', season: events[0].match.season?.year,
        matchCount: new Set(selected.map(({ matchId }) => matchId)).size,
      }, cache)
    }
  }

  const lineups = await prisma.matchLineup.findMany({
    where: { playerId, match: { ...premierLeagueMatchWhere, status: 'FINISHED' } },
    select: { matchId: true, teamId: true, match: { select: {
      id: true, rawData: true, season: { select: { year: true } },
      homeTeam: { select: { id: true, name: true, shortName: true } },
      awayTeam: { select: { id: true, name: true, shortName: true } },
    } } },
    orderBy: [{ match: { utcDate: 'desc' } }, { matchId: 'desc' }, { teamId: 'asc' }],
    distinct: ['matchId'],
    take: 20,
  })

  const coveredMatches = []
  for (let index = 0; index < lineups.length; index += 5) {
    const batches = await Promise.all(lineups.slice(index, index + 5).flatMap(({ matchId, teamId, match }) => {
      if (!isHistoricalEventMatch(match.rawData)) return []
      return [(async () => {
        const events = await readStatsBombEvents(matchId, true)
        if (!statsBombCoverage(match, events).statistics) return null
        const playerEvents = events.filter((event) => event.team?.id === teamId && event.player?.id === playerId && (event.period ?? 1) <= 4)
        const points = shots ? buildStatsBombShotMap(playerEvents, matchId)
          .filter(({ x, y }) => x >= 0 && x <= 100 && y >= 0 && y <= 100)
          .map(({ x, y, providerXg }) => ({ x, y, xG: providerXg, intensity: 1 }))
          : buildStatsBombHeatmap(playerEvents, playerId)
        return points.length ? { season: match.season?.year, points } : null
      })()]
    }))
    coveredMatches.push(...batches.filter((entry) => entry !== null))
  }

  const season = coveredMatches[0]?.season
  const latestMatches = coveredMatches.filter((entry) => entry.season === season)
  const points = latestMatches.flatMap((entry) => entry.points)
  return NextResponse.json({
    available: points.length > 0,
    points,
    source: points.length > 0 ? 'statsbomb-open-data' : 'unavailable',
    season, matchCount: latestMatches.length,
  }, {
    headers: { 'Cache-Control': points.length ? 'public, s-maxage=3600, stale-while-revalidate=86400' : 'public, s-maxage=60' },
  })
}
