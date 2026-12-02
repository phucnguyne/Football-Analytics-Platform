import prisma from '@app/database/src/client'
import type { Player, PlayerMatchStat } from '@app/database'
import type { PlayerSeasonMetrics } from '@/lib/api-football'
import { isPlaceholderPlayerName } from '@/lib/data-source'
import { playerMetricValue, playerRadarMetrics, type PlayerMetricValues } from '@/lib/player-metrics'

const minimumMinutes = 90
const round = (value: number) => Math.round(value * 100) / 100
const clubSelect = { id: true, name: true, shortName: true, crest: true } as const
const playerSelect = { id: true, name: true, position: true, nationality: true, shirtNumber: true } as const

interface CohortPlayer {
  player: Pick<Player, 'id' | 'name' | 'position' | 'nationality' | 'shirtNumber'>
  team: { id: number; name: string; shortName: string; crest: string | null } | undefined
  stats: PlayerSeasonMetrics
}

function aggregatePlayerMatches(matches: PlayerMatchStat[]): PlayerSeasonMetrics {
  const minutes = matches.reduce((sum, row) => sum + row.minutes, 0)
  type Count = 'goals' | 'assists' | 'shots' | 'tackles' | 'interceptions' | 'xG' | 'xA' |
    'passes' | 'passesCompleted' | 'keyPasses' | 'dribbles' | 'dribblesCompleted' | 'saves' | 'goalsConceded'
  const total = (key: Count) => matches.every((row) => typeof row[key] === 'number')
    ? matches.reduce((sum, row) => sum + (row[key] ?? 0), 0) : null
  const per90 = (key: Count) => {
    const value = total(key)
    return value !== null && minutes > 0 ? round(value * 90 / minutes) : null
  }
  const percentage = (numerator: Count, denominator: Count) => {
    const made = total(numerator)
    const attempted = total(denominator)
    return made !== null && attempted !== null && attempted > 0 && made <= attempted
      ? round(made * 100 / attempted) : null
  }
  const saves = total('saves')
  const goalsConceded = total('goalsConceded')
  const shotsFaced = saves !== null && goalsConceded !== null ? saves + goalsConceded : 0
  const ratings = matches.flatMap(({ rating }) => typeof rating === 'number' ? [rating] : [])
  return {
    matchesPlayed: matches.length, minutesPlayed: minutes, goals: total('goals'), assists: total('assists'),
    xG: per90('xG'), xA: per90('xA'), shotsPer90: per90('shots'), tacklesPer90: per90('tackles'),
    shotsTotal: total('shots'), tacklesTotal: total('tackles'), interceptionsTotal: total('interceptions'),
    passesTotal: total('passes'), passesCompleted: total('passesCompleted'), keyPassesPer90: per90('keyPasses'),
    interceptions: per90('interceptions'), passCompletion: percentage('passesCompleted', 'passes'),
    dribblesSuccess: percentage('dribblesCompleted', 'dribbles'), progressivePasses: null,
    saves, goalsConceded, savesPer90: per90('saves'), goalsConcededPer90: per90('goalsConceded'),
    savePercentage: saves !== null && shotsFaced > 0 ? round(saves * 100 / shotsFaced) : null,
    passesPer90: per90('passes'),
    averageRating: ratings.length ? round(ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length) : null,
  }
}

export async function getPlayerComparisonSeasons(playerId: number, teamId: number, competition?: { id: number; name: string }) {
  const league = competition ? { OR: [{ id: competition.id }, { name: competition.name }] } : undefined
  const season = { league }
  const [snapshots, appearances] = await Promise.all([
    prisma.playerSeasonSnapshot.findMany({
      where: { playerId, teamId, season },
      select: { season: { select: { year: true, league: { select: { name: true } } } }, metrics: true },
      orderBy: [{ season: { year: 'desc' } }, { seasonId: 'asc' }],
    }),
    prisma.playerMatchStat.findMany({
      where: { playerId, teamId, match: { status: 'FINISHED', season: { is: season } } },
      include: { match: { select: { season: { select: { id: true, year: true, league: { select: { name: true } } } } } } },
    }),
  ])
  const groups = new Map<string, typeof appearances>()
  for (const row of appearances) {
    if (!row.match.season) continue
    const key = `${row.match.season.id}:${row.source}`
    const group = groups.get(key) ?? []
    group.push(row)
    groups.set(key, group)
  }
  return [
    ...snapshots.map(({ season, metrics }) => ({
      season: season.year, competition: season.league.name, source: 'API-Football' as const,
      coverage: 'season' as const, stats: metrics as unknown as PlayerSeasonMetrics,
    })),
    ...[...groups.values()].flatMap((rows) => {
      const { match, source } = rows[0]
      if (!match.season) return []
      return [{
        season: match.season.year, competition: match.season.league.name,
        source: source === 'HIGHLIGHTLY' ? 'Highlightly' as const : 'API-Football' as const,
        coverage: 'matches' as const, stats: aggregatePlayerMatches(rows),
      }]
    }),
  ]
}

export async function getRecordedPlayerSeason(
  player: Pick<Player, 'id' | 'position'>, preferredTeamId?: number,
) {
  const [match, snapshots] = await Promise.all([
    prisma.playerMatchStat.findFirst({
      where: {
        playerId: player.id, match: { seasonId: { not: null }, status: 'FINISHED' },
      },
      select: { source: true, teamId: true, match: { select: { seasonId: true, season: { select: { year: true } } } } },
      orderBy: [{ match: { utcDate: 'desc' } }, { matchId: 'desc' }, { source: 'asc' }],
    }),
    prisma.playerSeasonSnapshot.findMany({
      where: { playerId: player.id },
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

  if (match?.match.seasonId && match.match.season && match.match.season.year > (latestSnapshotYear ?? 0)) {
    const seasonId = match.match.seasonId
    const rows = await prisma.playerMatchStat.findMany({
      where: { source: match.source, match: { seasonId, status: 'FINISHED' }, player: { position: player.position } },
      include: { player: { select: playerSelect }, match: { select: { homeTeam: { select: clubSelect }, awayTeam: { select: clubSelect } } } },
    })
    const byPlayer = new Map<number, typeof rows>()
    const targetTeamId = rows.some((row) => row.playerId === player.id && row.teamId === preferredTeamId)
      ? preferredTeamId : match.teamId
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
      source: match.source === 'HIGHLIGHTLY' ? 'highlightly' as const : 'api-football' as const,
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
