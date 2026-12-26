import { logServerError } from '@/lib/server-logger'
import { footballDataPerson } from '@app/database/src/football-data-payload'
import { fetchProvider } from '@/lib/provider-timing'
import { isPremierLeaguePerson } from '@/lib/resolve-competition-season'
import { premierLeagueMatchWhere, premierLeaguePlayerWhere, premierLeagueWhere } from '@/lib/competition-seasons'
import { NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import { teamKey } from '@app/database/src/match-coverage'
import { getPlayerCareerTeams, resolveApiFootballPlayerId } from '@/lib/api-football'
import { isPlaceholderPlayerName } from '@/lib/data-source'
import type { CareerHistory } from '@/lib/career-history'
import type { PlayerSeasonMetrics } from '@/lib/api-football'
import { env } from '@/lib/env'

const appearanceSelect = {
  teamId: true,
  match: { select: {
    season: { select: { year: true } },
    homeTeam: { select: { id: true, name: true } },
    awayTeam: { select: { id: true, name: true } },
  } },
} as const

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ playerId: string }> },
) {
  const id = Number((await params).playerId)
  if (!Number.isSafeInteger(id) || id <= 0) {
    return NextResponse.json({ error: 'invalid player id' }, { status: 400 })
  }

  try {
    const player = await prisma.player.findUnique({
      where: { id, ...premierLeaguePlayerWhere },
      select: {
        name: true,
        apiFootballId: true,
        seasonSnapshots: {
          where: { season: { league: premierLeagueWhere } },
          select: { team: { select: { id: true, name: true } }, season: { select: { year: true } }, metrics: true },
          orderBy: [{ season: { year: 'desc' } }, { teamId: 'asc' }],
        },
        matchStats: { where: { minutes: { gt: 0 }, match: { ...premierLeagueMatchWhere, status: 'FINISHED' } }, select: appearanceSelect },
        soccerDataMatchStats: { where: { minutes: { gt: 0 }, match: { ...premierLeagueMatchWhere, status: 'FINISHED' } }, select: appearanceSelect },
        teams: {
          select: { from: true, to: true, team: { select: { id: true, name: true, seasons: {
            where: { season: { league: premierLeagueWhere } },
            select: { season: { select: { startDate: true, endDate: true } } },
          } } } },
          orderBy: [{ from: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
        },
        stats: {
          select: { dataSource: true, seasonId: true, matchesPlayed: true, minutesPlayed: true, goals: true, assists: true },
        },
      },
    })
    let name = player?.name
    if (!name) {
      const response = await fetchProvider(`${env.FOOTBALL_DATA_API_URL}/persons/${id}`, {
        headers: { 'X-Auth-Token': env.FOOTBALL_DATA_API_KEY },
        redirect: 'error',
        next: { revalidate: 3600 },
        signal: AbortSignal.timeout(5000),
      })
      if (response.status === 404) return NextResponse.json({ error: 'player not found' }, { status: 404 })
      if (!response.ok) return NextResponse.json({ error: 'player provider unavailable' }, { status: 502 })
      const parsed = footballDataPerson.safeParse(await response.json())
      if (!parsed.success || parsed.data.id !== id || !await isPremierLeaguePerson(parsed.data)) return NextResponse.json({ error: 'player not found' }, { status: 404 })
      name = parsed.data.name
    }
    if (!name || isPlaceholderPlayerName(name)) {
      return NextResponse.json({ error: 'player not found' }, { status: 404 })
    }

    const stats = player?.stats?.dataSource === 'REAL' ? player.stats : null
    const [providerClubs, season] = await Promise.all([
      resolveApiFootballPlayerId(id, name, player?.apiFootballId)
        .then((providerId) => providerId ? getPlayerCareerTeams(providerId) : [])
        .catch(() => []),
      stats?.seasonId
        ? prisma.season.findFirst({ where: { id: stats.seasonId, league: premierLeagueWhere }, select: { year: true } })
        : null,
    ])
    const verifiedSeasons = player?.seasonSnapshots?.map(({ season, team, metrics }) => {
      const { matchesPlayed, minutesPlayed, goals, assists } = metrics as unknown as PlayerSeasonMetrics
      return { year: season.year, team: team.name, matchesPlayed, minutesPlayed, goals, assists }
    })
    const clubs: CareerHistory['clubs'] = []
    for (const { team, from, to } of player?.teams ?? []) {
      const premierLeagueTenure = team.seasons.some(({ season }) =>
        (!from || from <= season.endDate) && (!to || to >= season.startDate))
      if (!premierLeagueTenure && clubs.some(club => teamKey(club.name) === teamKey(team.name))) continue
      clubs.push({
        id: team.id, name: team.name,
        from: premierLeagueTenure ? from?.toISOString() ?? null : null,
        to: premierLeagueTenure ? to?.toISOString() ?? null : null,
        seasons: [], source: 'database',
      })
    }
    const undatedClubs = new Map<string, CareerHistory['clubs'][number]>()
    for (const club of clubs) {
      if (!club.from && !club.to) undatedClubs.set(teamKey(club.name), club)
    }
    function addSeasons(team: { id: number; name: string }, seasons: number[], source: 'database' | 'api-football') {
      const key = teamKey(team.name)
      if (!seasons.length && !clubs.some((club) => teamKey(club.name) === key)) {
        const record = { ...team, from: null, to: null, seasons: [], source }
        clubs.push(record)
        undatedClubs.set(key, record)
      }
      for (const year of seasons) {
        const start = `${year}-07-01`
        const end = `${year + 1}-07-01`
        const tenures = clubs.filter((club) => teamKey(club.name) === key && (club.from || club.to) &&
          (!club.from || club.from < end) && (!club.to || club.to >= start))
        let record = tenures.length === 1 ? tenures[0] : undatedClubs.get(key)
        if (!record) {
          record = { ...team, from: null, to: null, seasons: [], source }
          clubs.push(record)
          undatedClubs.set(key, record)
        }
        if (!record.seasons.includes(year)) record.seasons.push(year)
      }
    }
    for (const { season, team } of player?.seasonSnapshots ?? []) addSeasons(team, [season.year], 'database')
    for (const { match, teamId } of [...(player?.matchStats ?? []), ...(player?.soccerDataMatchStats ?? [])]) {
      const team = [match.homeTeam, match.awayTeam].find(({ id }) => id === teamId)
      if (team && match.season) addSeasons(team, [match.season.year], 'database')
    }
    // A provider's club history includes every competition. Only local EPL evidence establishes a season here.
    for (const { team } of providerClubs) addSeasons(team, [], 'api-football')
    for (const club of clubs) club.seasons.sort((a, b) => b - a)
    clubs.sort((a, b) => (b.seasons[0] ?? Number(b.from?.slice(0, 4) ?? 0)) -
      (a.seasons[0] ?? Number(a.from?.slice(0, 4) ?? 0)))
    const history: CareerHistory = {
      clubs,
      seasonStats: stats && season ? {
        season: season.year, matchesPlayed: stats.matchesPlayed,
        minutesPlayed: stats.minutesPlayed, goals: stats.goals, assists: stats.assists,
      } : null,
      ...(verifiedSeasons?.length ? { verifiedSeasons } : {}),
    }
    return NextResponse.json(history, {
      headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' },
    })
  } catch {
    logServerError('player_career_failed', { status: 500 })
    return NextResponse.json({ error: 'career data unavailable' }, { status: 503 })
  }
}
