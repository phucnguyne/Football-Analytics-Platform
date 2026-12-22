import { premierLeagueTeamWhere, isPremierLeagueClub } from '@/lib/competition-seasons'
import { isPremierLeaguePerson } from '@/lib/resolve-competition-season'
import { premierLeaguePlayerWhere } from '@/lib/competition-seasons'
import { fetchProvider, measureProviderCalls } from '@/lib/provider-timing'
import { isPlaceholderPlayerName } from '@/lib/data-source'
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import { generateComparisonVerdict, getPlayerStyleTags } from '@/lib/player-analytics'
import { env } from '@/lib/env'
import { apiFootballSeasonYear, getApiFootballLeagueId, getPlayerSeasonMetricsForTeam, type PlayerSeasonMetrics } from '@/lib/api-football'
import { getCompetition } from '@/lib/competition-seasons'
import { getPlayerComparisonSeasons } from '@/lib/player-seasons'
import { playerMetricValue, playerTableMetrics } from '@/lib/player-metrics'
import { playerPositionGroup } from '@/lib/player-position'
import { LOCAL_PLAYER_ID_START } from '@app/database/src/player-identities'
import type { Prisma } from '@app/database'

interface ProviderPerson {
  id: number
  name: string
  position?: string | null
  section?: string | null
  dateOfBirth?: string | null
  nationality?: string | null
  shirtNumber?: number | null
  photo?: string | null
  currentTeam?: {
    id: number
    name: string
    shortName?: string | null
    crest?: string | null
  } | null
}

async function getPlayer(id: number) {
  const include = {
    stats: true,
    teams: { where: { team: premierLeagueTeamWhere }, include: { team: true }, orderBy: [{ to: { sort: 'desc', nulls: 'first' } }, { rosterCurrent: 'desc' }, { from: { sort: 'desc', nulls: 'last' } }] },
  } satisfies Prisma.PlayerInclude
  const player = await prisma.player.findUnique({ where: { id, ...premierLeaguePlayerWhere }, include }) ??
    await prisma.player.findUnique({ where: { footballDataId: id, ...premierLeaguePlayerWhere }, include })

  if (player) return player
  if (id >= LOCAL_PLAYER_ID_START) return null

  const response = await fetchProvider(`${env.FOOTBALL_DATA_API_URL}/persons/${id}`, {
    redirect: "error",    headers: { 'X-Auth-Token': env.FOOTBALL_DATA_API_KEY },
    next: { revalidate: 3600 },
  })
  if (!response.ok) {
    if (response.status === 404) return null
    throw new Error(`Player provider request failed (${response.status})`)
  }

  const person = (await response.json()) as ProviderPerson
  if (!await isPremierLeaguePerson(person)) return null
  return {
    id: person.id,
    name: person.name,
    position: playerPositionGroup(person.position, person.section),
    dateOfBirth: person.dateOfBirth,
    nationality: person.nationality,
    shirtNumber: person.shirtNumber,
    photo: person.photo,
    stats: null,
    teams: person.currentTeam
      ? [{
          team: {
            id: person.currentTeam.id,
            name: person.currentTeam.name,
            shortName: person.currentTeam.shortName ?? person.currentTeam.name,
            crest: person.currentTeam.crest ?? null,
          },
        }]
      : [],
  }
}

type ComparisonTeam = {
  id: number
  name: string
  shortName?: string | null
  crest?: string | null
}

async function getTeamForComparison(
  teamId: number,
  fallback?: ComparisonTeam,
): Promise<ComparisonTeam | undefined> {
  if (!Number.isInteger(teamId) || teamId <= 0) return fallback
  if (fallback?.id === teamId) return fallback

  const team = await prisma.team.findUnique({
    where: { id: teamId, ...premierLeagueTeamWhere },
    select: { id: true, name: true, shortName: true, crest: true },
  })
  if (team) return team

  const response = await fetchProvider(`${env.FOOTBALL_DATA_API_URL}/teams/${teamId}`, {
    redirect: "error",    headers: { 'X-Auth-Token': env.FOOTBALL_DATA_API_KEY },
    next: { revalidate: 3600 },
  })
  if (!response.ok) return undefined

  const data = await response.json() as ComparisonTeam & { runningCompetitions?: { code?: string }[] }
  if (!isPremierLeagueClub(data)) return undefined
  return data.id === teamId && data.name ? data : undefined
}

export function GET(req: NextRequest) {
  return measureProviderCalls(() => load(req))
}

async function load(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams
  const p1Str = searchParams.get('p1')
  const p2Str = searchParams.get('p2')

  const p1Id = Number(p1Str)
  const p2Id = Number(p2Str)
  const p1TeamId = Number(searchParams.get('p1TeamId'))
  const p2TeamId = Number(searchParams.get('p2TeamId'))
  const competition1 = getCompetition(searchParams.get('p1Competition') ?? 'PL')
  const competition2 = getCompetition(searchParams.get('p2Competition') ?? 'PL')
  if (!competition1 || !competition2) return NextResponse.json({ error: 'Unsupported competition' }, { status: 404 })

  if (!Number.isInteger(p1Id) || !Number.isInteger(p2Id) || p1Id <= 0 || p2Id <= 0) {
    return NextResponse.json({ error: 'both p1 and p2 are required and must be valid integers' }, { status: 400 })
  }
  if (p1Id === p2Id) {
    return NextResponse.json({ error: 'choose two different players' }, { status: 400 })
  }

  try {
    const [p1, p2] = await Promise.all([
      getPlayer(p1Id),
      getPlayer(p2Id),
    ])

    if (!p1 || !p2 || isPlaceholderPlayerName(p1.name) || isPlaceholderPlayerName(p2.name)) {
      return NextResponse.json({ error: 'one or both players not found' }, { status: 404 })
    }

    const position1 = playerPositionGroup(p1.position)
    const position2 = playerPositionGroup(p2.position)
    if (!position1 || !position2) {
      return NextResponse.json({ error: 'positionUnavailable' }, { status: 422 })
    }
    if ((position1 === 'GOALKEEPER') !== (position2 === 'GOALKEEPER')) {
      return NextResponse.json({ error: 'incompatiblePositions' }, { status: 422 })
    }

    type DatabaseComparisonStats = NonNullable<typeof p1.stats> &
      Pick<PlayerSeasonMetrics, 'savesPer90' | 'savePercentage'>
    type Candidate = {
      stats: PlayerSeasonMetrics | DatabaseComparisonStats
      season: number
      competition: string
      source: 'Highlightly' | 'API-Football' | 'Opta' | 'Soccer Data' | 'database'
      coverage: 'season' | 'matches'
      exportedAt?: string
    }

    const [team1, team2] = await Promise.all([
      getTeamForComparison(p1TeamId, p1.teams[0]?.team),
      getTeamForComparison(p2TeamId, p2.teams[0]?.team),
    ])
    if ((p1TeamId && !team1) || (p2TeamId && !team2)) {
      return NextResponse.json({ error: 'selected team not found' }, { status: 404 })
    }
    const season = apiFootballSeasonYear()
    const availableSeasons = env.API_FOOTBALL_SEASON ? [season] : [season, season - 1]
    const candidates = async (player: typeof p1, team: ComparisonTeam | undefined, competition: typeof competition1) => {
      if (!team) return []
      const rows: Candidate[] = await getPlayerComparisonSeasons(player.id, team.id, competition)
      const trusted = player.stats
      if (trusted?.dataSource === 'REAL' && trusted.seasonId && player.teams.length > 0 &&
        player.teams.every((membership) => membership.team.id === team.id)) {
        const persisted = await prisma.season.findUnique({
          where: { id: trusted.seasonId }, select: { year: true, league: { select: { id: true, name: true } } },
        })
        if (persisted && (!competition || persisted.league.id === competition.id || persisted.league.name === competition.name)) {
          rows.push({ stats: { ...trusted, savesPer90: null, savePercentage: null }, season: persisted.year,
            competition: persisted.league.name, source: 'database', coverage: 'season' })
        }
      }
      return rows
    }
    const [first, second] = await Promise.all([candidates(p1, team1, competition1), candidates(p2, team2, competition2)])
    const compatible = (a: Candidate, b: Candidate) => a.season === b.season && a.source === b.source &&
      a.coverage === b.coverage && a.exportedAt === b.exportedAt &&
      (a.competition === b.competition || (!!competition1 && !!competition2))
    const rank = (a: Candidate, b: Candidate) => b.season - a.season ||
      Number(b.coverage === 'season') - Number(a.coverage === 'season') ||
      (b.stats.matchesPlayed ?? 0) - (a.stats.matchesPlayed ?? 0)
    const shared = () => {
      first.sort(rank)
      second.sort(rank)
      for (const a of first) {
        const b = second.find((candidate) => compatible(a, candidate))
        if (b) return [a, b] as const
      }
      return null
    }
    if (!shared()) {
      const provider = async (rows: Candidate[], player: typeof p1, team: ComparisonTeam | undefined,
        year: number, competition: typeof competition1) => {
        const leagueId = competition ? getApiFootballLeagueId(competition.code) : undefined
        if (!team || (competition && !leagueId) || rows.some((row) => row.season === year && row.source === 'API-Football' && row.coverage === 'season')) return
        const stats = await (leagueId ? getPlayerSeasonMetricsForTeam(player.name, team.name, year, leagueId)
          : getPlayerSeasonMetricsForTeam(player.name, team.name, year)).catch(() => null)
        if (stats) rows.push({ stats, season: year, competition: competition?.name ?? stats.competition ?? '',
          source: 'API-Football', coverage: 'season' })
      }
      for (const year of availableSeasons) {
        await Promise.all([provider(first, p1, team1, year, competition1), provider(second, p2, team2, year, competition2)])
        if (shared()) break
      }
    }
    const pair = shared()
    const selected1 = pair?.[0] ?? first[0]
    const selected2 = pair?.[1] ?? second[0]
    const statsSource = pair?.[0].source ?? null
    const statsSeason = pair?.[0].season ?? null

    const formatPlayer = (
      player: Awaited<ReturnType<typeof getPlayer>>,
      candidate?: Candidate,
      selectedTeam?: ComparisonTeam,
    ) => {
      if (!player) return null
      const team = selectedTeam ?? player.teams[0]?.team
      const stats = candidate?.stats ?? null
      return {
        id: player.id,
        name: player.name,
        position: player.position,
        dateOfBirth: player.dateOfBirth,
        nationality: player.nationality,
        shirtNumber: player.shirtNumber,
        photo: player.photo,
        team: team
          ? {
              id: team.id,
              name: team.name,
              shortName: team.shortName,
              crest: team.crest,
            }
          : null,
        stats,
        statsContext: candidate ? {
          source: candidate.source, season: candidate.season, competition: candidate.competition,
          coverage: candidate.coverage, exportedAt: candidate.exportedAt,
        } : null,
        styleTags: getPlayerStyleTags(stats),
      }
    }

    const player1 = formatPlayer(p1, selected1, team1)
    const player2 = formatPlayer(p2, selected2, team2)
    const goalkeeper = position1 === 'GOALKEEPER'
    const metricsAvailable = !!pair && playerTableMetrics(goalkeeper).some((key) =>
      playerMetricValue(player1?.stats, key) !== null && playerMetricValue(player2?.stats, key) !== null,
    )
    const verdictMetricsAvailable = !!pair && !goalkeeper && (
      ['xG', 'progressivePasses', 'tacklesPer90'] as const
    ).some((key) =>
      typeof player1?.stats?.[key] === 'number' &&
      typeof player2?.stats?.[key] === 'number' &&
      !('metricMatches' in player1.stats && player1.stats.metricMatches?.[key]) &&
      !('metricMatches' in player2.stats && player2.stats.metricMatches?.[key]),
    )
    const verdict = verdictMetricsAvailable
      ? generateComparisonVerdict(player1, player2)
      : null

    return NextResponse.json({
      player1,
      player2,
      verdict,
      metricsAvailable,
      comparable: !!pair,
      statsSource,
      statsProvenance: selected1 || selected2 ? 'real' : 'unavailable',
      statsSeason,
    }, {
      headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' },
    })
  } catch (error) {
    console.error('Error comparing players:', error)
    return NextResponse.json({ error: 'Unable to compare players' }, { status: 502 })
  }
}
