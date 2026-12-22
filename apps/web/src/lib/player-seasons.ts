import prisma from '@app/database/src/client'
import type { Player, PlayerMatchStat, SoccerDataPlayerMatchStat } from '@app/database'
import type { OptaPlayerMetric } from '@app/database/src/opta-player-metrics'
import type { PlayerSeasonMetrics } from '@/lib/api-football'
import { isPlaceholderPlayerName } from '@/lib/data-source'
import { playerMetricValue, playerRadarMetrics, type PlayerMetricValues } from '@/lib/player-metrics'
import { premierLeagueMatchWhere, premierLeagueWhere } from '@/lib/competition-seasons'

const minimumMinutes = 90
const round = (value: number) => Math.round(value * 100) / 100
const clubSelect = { id: true, name: true, shortName: true, crest: true } as const
const playerSelect = { id: true, name: true, position: true, nationality: true, shirtNumber: true } as const

interface CohortPlayer {
  player: Pick<Player, 'id' | 'name' | 'position' | 'nationality' | 'shirtNumber'>
  team: { id: number; name: string; shortName: string; crest: string | null } | undefined
  stats: PlayerSeasonMetrics
}

type MatchSample = Pick<PlayerMatchStat, 'minutes' | 'rating'> & Partial<Omit<PlayerMatchStat, 'source'> & SoccerDataPlayerMatchStat>

function aggregatePlayerMatches(matches: MatchSample[]): PlayerSeasonMetrics {
  const minutes = matches.reduce((sum, row) => sum + row.minutes, 0)
  type Count = 'goals' | 'assists' | 'shots' | 'tackles' | 'interceptions' | 'xG' | 'xA' |
    'passes' | 'passesCompleted' | 'keyPasses' | 'dribbles' | 'dribblesCompleted' | 'saves' | 'goalsConceded' |
    'shotsOnTarget' | 'clearances' | 'recoveries' | 'aerialDuelsWon' | 'touches'
  const metricMatches: Record<string, number> = {}
  const recorded = (metric: string, keys: Count[]) => {
    const rows = matches.filter(row => keys.every(key => typeof row[key] === 'number'))
    if (rows.length && rows.length < matches.length) metricMatches[metric] = rows.length
    return rows
  }
  const sum = (rows: MatchSample[], key: Count) => rows.reduce((value, row) => value + (row[key] ?? 0), 0)
  const total = (key: Count, metric: string = key) => {
    const rows = recorded(metric, [key])
    return rows.length ? sum(rows, key) : null
  }
  const per90 = (key: Count, metric: string) => {
    const rows = recorded(metric, [key])
    const sampleMinutes = rows.reduce((value, row) => value + row.minutes, 0)
    return sampleMinutes > 0 ? round(sum(rows, key) * 90 / sampleMinutes) : null
  }
  const percentage = (numerator: Count, denominator: Count, metric: string, includeNumerator = false) => {
    const rows = recorded(metric, [numerator, denominator])
    const made = sum(rows, numerator)
    const attempted = sum(rows, denominator) + (includeNumerator ? made : 0)
    return attempted > 0 && made <= attempted ? round(made * 100 / attempted) : null
  }
  const ratings = matches.flatMap(({ rating }) => typeof rating === 'number' ? [rating] : [])
  if (ratings.length && ratings.length < matches.length) metricMatches.averageRating = ratings.length
  const stats: PlayerSeasonMetrics = {
    matchesPlayed: matches.length, minutesPlayed: minutes, goals: total('goals'), assists: total('assists'),
    goalsPer90: per90('goals', 'goalsPer90'), assistsPer90: per90('assists', 'assistsPer90'),
    xG: per90('xG', 'xG'), xA: per90('xA', 'xA'),
    shotsPer90: per90('shots', 'shotsPer90'), tacklesPer90: per90('tackles', 'tacklesPer90'),
    shotsTotal: total('shots', 'shotsTotal'), tacklesTotal: total('tackles', 'tacklesTotal'),
    shotsOnTarget: total('shotsOnTarget'), clearances: total('clearances'), recoveries: total('recoveries'),
    aerialDuelsWon: total('aerialDuelsWon'), touches: total('touches'),
    interceptionsTotal: total('interceptions', 'interceptionsTotal'),
    passesTotal: total('passes', 'passesTotal'), passesCompleted: total('passesCompleted'),
    keyPassesPer90: per90('keyPasses', 'keyPassesPer90'),
    interceptions: per90('interceptions', 'interceptions'), passCompletion: percentage('passesCompleted', 'passes', 'passCompletion'),
    dribblesSuccess: percentage('dribblesCompleted', 'dribbles', 'dribblesSuccess'), progressivePasses: null,
    saves: total('saves'), goalsConceded: total('goalsConceded'),
    savesPer90: per90('saves', 'savesPer90'), goalsConcededPer90: per90('goalsConceded', 'goalsConcededPer90'),
    savePercentage: percentage('saves', 'goalsConceded', 'savePercentage', true),
    passesPer90: per90('passes', 'passesPer90'),
    averageRating: ratings.length ? round(ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length) : null,
  }
  return Object.keys(metricMatches).length ? { ...stats, metricMatches } : stats
}

export function optaComparisonMetrics(row: {
  matchesPlayed: number
  minutesPlayed: number
  metrics: unknown
}): PlayerSeasonMetrics {
  const { matchesPlayed, minutesPlayed } = row
  const values = row.metrics && typeof row.metrics === 'object' && !Array.isArray(row.metrics)
    ? row.metrics as Partial<Record<OptaPlayerMetric, unknown>> : {}
  const metric = (key: OptaPlayerMetric) => {
    const value = values[key]
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
  }
  const per90 = (key: OptaPlayerMetric) => {
    const total = metric(key)
    return total !== null && minutesPlayed > 0 ? round(total * 90 / minutesPlayed) : null
  }
  return {
    matchesPlayed, minutesPlayed,
    goals: metric('goals'), assists: metric('assists'),
    xG: per90('xGTotal'), xA: per90('xATotal'),
    shotsTotal: metric('shotsTotal'), shotsOnTarget: metric('shotsOnTarget'), shotsPer90: per90('shotsTotal'),
    passesTotal: metric('passesTotal'), passesCompleted: metric('passesCompleted'),
    passCompletion: metric('passCompletion'), passesPer90: per90('passesTotal'),
    tacklesTotal: metric('tacklesTotal'), tacklesPer90: per90('tacklesTotal'),
    interceptionsTotal: metric('interceptionsTotal'), interceptions: per90('interceptionsTotal'),
    blocks: metric('blocks'), clearances: metric('clearances'), recoveries: metric('recoveries'),
    aerialDuelsWon: metric('aerialDuelsWon'), groundDuelsWon: metric('groundDuelsWon'),
    saves: metric('saves'), savesPer90: per90('saves'), savePercentage: metric('savePercentage'),
    goalsConceded: metric('goalsConceded'), goalsConcededPer90: per90('goalsConceded'),
    progressivePasses: null, dribblesSuccess: null,
  }
}

export async function getPlayerComparisonSeasons(playerId: number, teamId: number, competition?: { id: number; name: string }) {
  if (competition && competition.name !== premierLeagueWhere.name) return []
  const season = { league: premierLeagueWhere }
  const boxWhere = { playerId, teamId, match: { ...premierLeagueMatchWhere, status: 'FINISHED' as const, season: { is: season } } }
  const seasonDetails = { select: { season: { select: { id: true, year: true, league: { select: { name: true } } } } } } as const
  const [snapshots, appearances, soccerData, opta] = await Promise.all([
    prisma.playerSeasonSnapshot.findMany({
      where: { playerId, teamId, season },
      select: { season: { select: { year: true, league: { select: { name: true } } } }, metrics: true },
      orderBy: [{ season: { year: 'desc' } }, { seasonId: 'asc' }],
    }),
    prisma.playerMatchStat.findMany({
      where: boxWhere, include: { match: seasonDetails },
    }),
    prisma.soccerDataPlayerMatchStat.findMany({ where: boxWhere, include: { match: seasonDetails } }),
    prisma.playerOptaSeason.findMany({
      where: { playerId, teamId, season, matchesPlayed: { gt: 0 }, minutesPlayed: { gt: 0 } },
      select: {
        season: { select: { year: true, league: { select: { name: true } } } },
        metrics: true, matchesPlayed: true, minutesPlayed: true, exportedAt: true,
      },
    }),
  ])
  const allAppearances = [...appearances, ...soccerData.map(row => ({ ...row, source: 'SOCCER_DATA' as const }))]
  const groups = new Map<string, typeof allAppearances>()
  for (const row of allAppearances) {
    if (!row.match.season) continue
    const key = `${row.match.season.id}:${row.source}`
    const group = groups.get(key) ?? []
    group.push(row)
    groups.set(key, group)
  }
  return [
    ...opta.map(row => ({
      season: row.season.year, competition: row.season.league.name, source: 'Opta' as const,
      coverage: 'season' as const, stats: optaComparisonMetrics(row), exportedAt: row.exportedAt.toISOString(),
    })),
    ...snapshots.map(({ season, metrics }) => ({
      season: season.year, competition: season.league.name, source: 'API-Football' as const,
      coverage: 'season' as const, stats: metrics as unknown as PlayerSeasonMetrics,
    })),
    ...[...groups.values()].flatMap((rows) => {
      const { match, source } = rows[0]
      if (!match.season) return []
      return [{
        season: match.season.year, competition: match.season.league.name,
        source: source === 'SOCCER_DATA' ? 'Soccer Data' as const : source === 'HIGHLIGHTLY' ? 'Highlightly' as const : 'API-Football' as const,
        coverage: 'matches' as const, stats: aggregatePlayerMatches(rows),
      }]
    }),
  ]
}

export async function getRecordedPlayerSeason(
  player: Pick<Player, 'id' | 'position'>, preferredTeamId?: number,
) {
  async function latestMatch(teamId?: number, seasonId?: number) {
    const where = { playerId: player.id, ...(teamId && { teamId }), match: { ...premierLeagueMatchWhere, seasonId: seasonId ?? { not: null }, status: 'FINISHED' as const } }
    const orderBy = [{ match: { utcDate: 'desc' as const } }, { matchId: 'desc' as const }]
    const select = { teamId: true, match: { select: { utcDate: true, seasonId: true, season: { select: { year: true } } } } } as const
    const [legacy, soccerData] = await Promise.all([
      prisma.playerMatchStat.findFirst({ where, select: { source: true, ...select }, orderBy: [...orderBy, { source: 'asc' }] }),
      prisma.soccerDataPlayerMatchStat.findFirst({ where, select, orderBy }),
    ])
    return soccerData && (!legacy || soccerData.match.utcDate >= legacy.match.utcDate)
      ? { ...soccerData, source: 'SOCCER_DATA' as const } : legacy
  }
  const [match, snapshots] = await Promise.all([
    latestMatch(),
    prisma.playerSeasonSnapshot.findMany({
      where: { playerId: player.id, season: { league: premierLeagueWhere } },
      select: { teamId: true, seasonId: true, season: { select: { year: true } }, metrics: true },
      orderBy: [{ season: { year: 'desc' } }, { seasonId: 'asc' }, { teamId: 'asc' }],
    }),
  ])
  const latestSnapshotYear = snapshots[0]?.season.year
  const selected = snapshots.filter((row) => row.season.year === latestSnapshotYear).sort((a, b) =>
    Number(b.teamId === preferredTeamId) - Number(a.teamId === preferredTeamId) ||
    ((b.metrics as unknown as PlayerSeasonMetrics).minutesPlayed ?? 0) -
      ((a.metrics as unknown as PlayerSeasonMetrics).minutesPlayed ?? 0),
  )[0]

  if (match?.match.seasonId && match.match.season && (match.match.season.year > (latestSnapshotYear ?? 0) ||
    (match.match.season.year === latestSnapshotYear && preferredTeamId && selected?.teamId !== preferredTeamId))) {
    const preferred = preferredTeamId && match.teamId !== preferredTeamId && await latestMatch(preferredTeamId, match.match.seasonId)
    const seasonId = match.match.seasonId
    const { source, teamId: targetTeamId } = preferred || match
    const where = { match: { ...premierLeagueMatchWhere, seasonId, status: 'FINISHED' as const }, player: { position: player.position } }
    const include = { player: { select: playerSelect }, match: { select: { homeTeam: { select: clubSelect }, awayTeam: { select: clubSelect } } } } as const
    const rows = match.match.season.year === latestSnapshotYear && targetTeamId !== preferredTeamId ? []
      : source === 'SOCCER_DATA' ? await prisma.soccerDataPlayerMatchStat.findMany({ where, include })
        : await prisma.playerMatchStat.findMany({ where: { ...where, source }, include })
    const byPlayer = new Map<number, (typeof rows)[number][]>()
    for (const row of rows) {
      if (row.playerId === player.id && row.teamId !== targetTeamId) continue
      const group = byPlayer.get(row.playerId) ?? []
      group.push(row)
      byPlayer.set(row.playerId, group)
    }
    const cohort = [...byPlayer.values()].map((group): CohortPlayer => {
      const first = group[0]
      const clubMinutes = new Map<number, { team: CohortPlayer['team']; minutes: number }>()
      for (const row of group) {
        const team = row.teamId === row.match.homeTeam.id ? row.match.homeTeam : row.match.awayTeam
        clubMinutes.set(team.id, { team, minutes: (clubMinutes.get(team.id)?.minutes ?? 0) + row.minutes })
      }
      const team = [...clubMinutes.values()].sort((a, b) => b.minutes - a.minutes)[0]?.team
      return { player: first.player, team, stats: aggregatePlayerMatches(group) }
    })
    const target = cohort.find((entry) => entry.player.id === player.id)
    if (target) return {
      source: source === 'SOCCER_DATA' ? 'soccer-data' as const : source === 'HIGHLIGHTLY' ? 'highlightly' as const : 'api-football' as const,
      coverage: 'matches' as const, season: match.match.season.year, target, cohort,
    }
  }

  if (!selected) return null
  const rows = await prisma.playerSeasonSnapshot.findMany({
    where: { seasonId: selected.seasonId, player: { position: player.position } },
    select: { team: { select: clubSelect }, player: { select: playerSelect }, metrics: true },
    orderBy: [{ playerId: 'asc' }, { teamId: 'asc' }],
  })
  const bestByPlayer = new Map<number, CohortPlayer>()
  for (const row of rows) {
    if (row.player.id === player.id && row.team.id !== selected.teamId) continue
    const stats = row.metrics as unknown as PlayerSeasonMetrics
    const previous = bestByPlayer.get(row.player.id)
    if (!previous || (stats.minutesPlayed ?? 0) > (previous.stats.minutesPlayed ?? 0)) {
      bestByPlayer.set(row.player.id, { player: row.player, team: row.team, stats })
    }
  }
  const target = bestByPlayer.get(player.id)
  if (!target) return null
  return { source: 'api-football' as const, coverage: 'season' as const, season: selected.season.year, target, cohort: [...bestByPlayer.values()] }
}

export function eligibleSeasonPeers(rows: CohortPlayer[], playerId: number) {
  return rows.filter(({ player, stats }) => player.id !== playerId && !isPlaceholderPlayerName(player.name) &&
    (stats.minutesPlayed ?? 0) >= minimumMinutes)
}

export function getPositionalAverages(rows: CohortPlayer[], goalkeeper = false): PlayerMetricValues {
  const metrics = playerRadarMetrics(goalkeeper)
  return Object.fromEntries(metrics.map((metric) => {
    const values = rows.flatMap(({ stats }) => {
      const value = playerMetricValue(stats, metric)
      return value === null ? [] : [value]
    })
    return [metric, values.length ? round(values.reduce((sum, value) => sum + value, 0) / values.length) : null]
  }))
}
