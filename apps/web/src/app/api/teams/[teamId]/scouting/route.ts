import { NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import { isPlaceholderPlayerName } from '@/lib/data-source'
import type { ScoutingReportData } from '@/lib/scouting-report'

const playerSelect = { id: true, name: true } as const
const seasonDates = { year: true, startDate: true, endDate: true } as const

function finishedClubMatches(teamId: number, seasonId: number) {
  return { seasonId, status: 'FINISHED' as const, OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] }
}

function recordedCount(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

type KeyPlayer = ScoutingReportData['keyPlayers'][number]

async function getKeyPlayers(teamId: number, seasonId: number, { startDate, endDate }: { startDate: Date; endDate: Date }) {
  const duringSeason = {
    AND: [
      { OR: [{ from: null }, { from: { lte: endDate } }] },
      { OR: [{ to: null }, { to: { gte: startDate } }] },
    ],
  }
  const scope = { teamId, seasonId }
  const [snapshots, opta, appearances, legacy] = await Promise.all([
    prisma.playerSeasonSnapshot.findMany({
      where: scope, select: { player: { select: playerSelect }, metrics: true },
    }),
    prisma.playerOptaSeason.findMany({
      where: { ...scope, matchesPlayed: { gt: 0 } },
      select: { player: { select: playerSelect }, metrics: true, matchesPlayed: true },
    }),
    prisma.playerMatchStat.findMany({
      where: { teamId, match: finishedClubMatches(teamId, seasonId) },
      select: { source: true, player: { select: playerSelect }, goals: true, assists: true },
    }),
    prisma.playerStats.findMany({
      where: {
        seasonId, dataSource: 'REAL', matchesPlayed: { gt: 0 },
        // Legacy totals have no teamId and are attributable only to a single club in this season.
        player: { teams: {
          some: { ...duringSeason, teamId },
          none: { ...duringSeason, teamId: { not: teamId } },
        } },
      },
      select: { player: { select: playerSelect }, matchesPlayed: true, goals: true, assists: true },
    }),
  ])

  const players = new Map<number, KeyPlayer>()
  const add = (player: KeyPlayer) => {
    if (!players.has(player.id) && !isPlaceholderPlayerName(player.name)) players.set(player.id, player)
  }
  for (const { player, metrics } of snapshots) {
    const stats = metrics as { matchesPlayed?: unknown; goals?: unknown; assists?: unknown } | null
    const matchesPlayed = recordedCount(stats?.matchesPlayed)
    if (matchesPlayed) add({
      ...player, matchesPlayed, goals: recordedCount(stats?.goals), assists: recordedCount(stats?.assists),
      source: 'api-football', coverage: 'season',
    })
  }
  for (const { player, metrics, matchesPlayed } of opta) {
    const stats = metrics as { goals?: unknown; assists?: unknown } | null
    add({
      ...player, matchesPlayed, goals: recordedCount(stats?.goals), assists: recordedCount(stats?.assists),
      source: 'opta', coverage: 'season',
    })
  }

  // Count each appearance once by selecting one match provider per player.
  const byProvider = new Map<string, typeof appearances>()
  for (const row of appearances) {
    if (players.has(row.player.id)) continue
    const key = `${row.player.id}:${row.source}`
    const group = byProvider.get(key) ?? []
    group.push(row)
    byProvider.set(key, group)
  }
  const groups = [...byProvider.values()].sort((a, b) =>
    b.length - a.length || Number(b[0].source === 'HIGHLIGHTLY') - Number(a[0].source === 'HIGHLIGHTLY'),
  )
  for (const rows of groups) {
    const { player, source } = rows[0]
    const total = (metric: 'goals' | 'assists') => rows.every((row) => row[metric] !== null)
      ? rows.reduce((sum, row) => sum + (row[metric] ?? 0), 0) : null
    add({
      ...player, matchesPlayed: rows.length, goals: total('goals'), assists: total('assists'),
      source: source === 'HIGHLIGHTLY' ? 'highlightly' : 'api-football', coverage: 'matches',
    })
  }
  for (const { player, ...stats } of legacy) add({ ...player, ...stats, source: 'database', coverage: 'season' })

  return [...players.values()].sort((a, b) =>
    (b.goals ?? -1) - (a.goals ?? -1) || (b.assists ?? -1) - (a.assists ?? -1) || a.id - b.id,
  ).slice(0, 5)
}

export async function GET(_request: Request, { params }: { params: Promise<{ teamId: string }> }) {
  const id = Number((await params).teamId)
  if (!Number.isSafeInteger(id) || id <= 0) {
    return NextResponse.json({ error: 'invalid team id' }, { status: 400 })
  }

  try {
    const team = await prisma.team.findUnique({
      where: { id }, select: { name: true, crest: true, venue: true, founded: true },
    })
    if (!team) return NextResponse.json({ error: 'team not found' }, { status: 404 })

    const standing = await prisma.standing.findFirst({
      where: { teamId: id, type: 'TOTAL', season: { isCurrent: true } },
      orderBy: [{ season: { year: 'desc' } }, { seasonId: 'asc' }, { id: 'asc' }],
      select: {
        seasonId: true, season: { select: { ...seasonDates, league: { select: { name: true } } } },
        position: true, points: true, updatedAt: true, playedGames: true, wins: true, draws: true,
        losses: true, goalsFor: true, goalsAgainst: true,
      },
    })
    const current = standing ?? await prisma.teamSeason.findFirst({
      where: { teamId: id, season: { isCurrent: true } },
      select: { seasonId: true, season: { select: seasonDates } },
      orderBy: [{ season: { year: 'desc' } }, { seasonId: 'asc' }],
    })
    const [matches, keyPlayers] = current ? await Promise.all([
      prisma.match.findMany({
        where: { ...finishedClubMatches(id, current.seasonId), score: { isNot: null } },
        select: {
          id: true, utcDate: true, homeTeamId: true, league: { select: { name: true } },
          homeTeam: { select: { name: true } }, awayTeam: { select: { name: true } },
          score: { select: { homeTeamGoals: true, awayTeamGoals: true, winner: true } },
        },
        orderBy: [{ utcDate: 'desc' }, { id: 'desc' }],
        take: 6,
      }),
      getKeyPlayers(id, current.seasonId, current.season),
    ]) : [[], []]
    const sources = new Set(keyPlayers.map((player) => player.source))

    const report: ScoutingReportData = {
      id, teamName: team.name, crest: team.crest, venue: team.venue, founded: team.founded,
      standing: standing ? {
        league: standing.season.league.name, year: standing.season.year, updatedAt: standing.updatedAt.toISOString(),
        position: standing.position, points: standing.points, playedGames: standing.playedGames,
        wins: standing.wins, draws: standing.draws, losses: standing.losses,
        goalsFor: standing.goalsFor, goalsAgainst: standing.goalsAgainst,
      } : null,
      recentForm: matches.flatMap((match) => {
        if (!match.score) return []
        const isHome = match.homeTeamId === id
        const goalsFor = isHome ? match.score.homeTeamGoals : match.score.awayTeamGoals
        const goalsAgainst = isHome ? match.score.awayTeamGoals : match.score.homeTeamGoals
        const winner = match.score.winner
        return [{
          id: match.id, date: match.utcDate.toISOString(), competition: match.league.name, isHome,
          opponent: isHome ? match.awayTeam.name : match.homeTeam.name,
          goalsFor, goalsAgainst,
          result: winner === 'DRAW' ? 'D' : winner ? ((winner === 'HOME') === isHome ? 'W' : 'L') :
            goalsFor === goalsAgainst ? 'D' : goalsFor > goalsAgainst ? 'W' : 'L',
        }]
      }),
      keyPlayers,
      playerStatsSeason: current?.season.year ?? null,
      playerStatsSource: sources.size > 1 ? 'multiple' : keyPlayers[0]?.source ?? null,
    }
    return NextResponse.json(report, {
      headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' },
    })
  } catch (error) {
    console.error('Scouting API error:', error)
    return NextResponse.json({ error: 'scouting data unavailable' }, { status: 503 })
  }
}
