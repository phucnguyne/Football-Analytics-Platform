import { logServerError } from '@/lib/server-logger'
import { footballDataPerson } from '@app/database/src/football-data-payload'
import { fetchProvider } from '@/lib/provider-timing'
import { isPremierLeaguePerson } from '@/lib/resolve-competition-season'
import { premierLeaguePlayerWhere, premierLeagueTeamWhere, premierLeagueWhere } from '@/lib/competition-seasons'
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import type { PlayerOptaSeason, Prisma } from '@app/database'
import { env } from '@/lib/env'
import { getPlayerSeasonMetricsForTeam, apiFootballSeasonYear } from '@/lib/api-football'
import { isPlaceholderPlayerName } from '@/lib/data-source'
import { eligibleSeasonPeers, getPositionalAverages, getRecordedPlayerSeason, optaComparisonMetrics } from '@/lib/player-seasons'
import { getLineupPlayerProfile } from '@/lib/lineup-profiles'
import { playerIdForPitchApiReference } from '@/lib/player-identity'
import { LOCAL_PLAYER_ID_START } from '@app/database/src/player-identities'

type OptaProfile = Pick<PlayerOptaSeason, 'exportedAt' | 'matchesPlayed' | 'minutesPlayed' | 'metrics'> & {
  team: string
  season: number
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ playerId: string }> }
) {
  const { playerId } = await params
  let id = Number(playerId)
  const identityOnly = req.nextUrl.searchParams.get('view') === 'identity'

  try {
    if (playerId.startsWith('lineup-')) {
      const profile = await getLineupPlayerProfile(playerId)
      if (!profile) return NextResponse.json({ error: 'not found' }, { status: 404 })
      const pitchId = /-(p_[A-Za-z0-9]+)$/.exec(playerId)?.[1]
      const linked = pitchId ? await playerIdForPitchApiReference(pitchId) : null
      if (linked === null) return NextResponse.json(profile, {
        headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' },
      })
      id = linked
    }
    if (/^p_[A-Za-z0-9]+$/.test(playerId)) {
      const linked = await playerIdForPitchApiReference(playerId)
      if (linked === null) return NextResponse.json({ error: 'not found' }, { status: 404 })
      id = linked
    }
    if (!Number.isSafeInteger(id) || id <= 0 || id > 2_147_483_647) return NextResponse.json({ error: 'invalid id' }, { status: 400 })

    const include = {
      teams: {
        where: { team: premierLeagueTeamWhere },
        include: { team: { include: { seasons: {
          where: { season: { league: premierLeagueWhere, isCurrent: true } }, select: { seasonId: true },
        } } } },
        orderBy: [{ to: { sort: 'desc', nulls: 'first' } }, { rosterCurrent: 'desc' }, { from: { sort: 'desc', nulls: 'last' } }],
      },
      stats: !identityOnly,
    } satisfies Prisma.PlayerInclude
    const player = await prisma.player.findUnique({ where: { id, ...premierLeaguePlayerWhere }, include }) ??
      await prisma.player.findUnique({ where: { footballDataId: id, ...premierLeaguePlayerWhere }, include })

    if (!player) {
      if (id >= LOCAL_PLAYER_ID_START || playerId.startsWith('p_') || playerId.startsWith('lineup-')) {
        return NextResponse.json({ error: 'not found' }, { status: 404 })
      }
      // Proxy to upstream if not found in our DB
      const res = await fetchProvider(
        `${env.FOOTBALL_DATA_API_URL}/persons/${playerId}`,
        { headers: { 'X-Auth-Token': env.FOOTBALL_DATA_API_KEY }, redirect: 'error' }
      )
      if (!res.ok) return NextResponse.json({ error: 'not found' }, { status: res.status })
      const parsed = footballDataPerson.safeParse(await res.json())
      if (!parsed.success || parsed.data.id !== id || !await isPremierLeaguePerson(parsed.data)) return NextResponse.json({ error: 'not found' }, { status: 404 })
      const person = parsed.data
      const team = person.currentTeam
      return NextResponse.json({
        id: person.id, name: person.name, position: person.position, dateOfBirth: person.dateOfBirth,
        nationality: person.nationality, shirtNumber: person.shirtNumber, photo: person.photo,
        currentTeam: team ? { id: team.id, name: team.name, shortName: team.shortName, crest: team.crest } : null,
      })
    }
    if (isPlaceholderPlayerName(player.name)) {
      return NextResponse.json({ error: 'not found' }, { status: 404 })
    }
    id = player.id
    const currentTeam = player.teams.find(({ to, rosterCurrent, team }) =>
      to == null && rosterCurrent !== false && team.seasons.length > 0)?.team
    if (identityOnly) {
      const team = currentTeam
      return NextResponse.json({
        id: player.id, name: player.name, position: player.position, photo: player.photo,
        pitchApiId: player.pitchApiId ?? undefined, footballDataId: player.footballDataId ?? undefined,
        team: team ? { id: team.id, name: team.name, shortName: team.shortName, crest: team.crest } : null,
      }, { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' } })
    }

    const legacyStats = player.stats?.dataSource === 'REAL' && player.stats.seasonId ? player.stats : null
    const databaseSeason = legacyStats?.seasonId
      ? await prisma.season.findFirst({ where: { id: legacyStats.seasonId, league: premierLeagueWhere }, select: { year: true } })
      : null
    const trustedStats = databaseSeason ? legacyStats : null
    const [recorded, [opta]] = await Promise.all([
      trustedStats ? null : getRecordedPlayerSeason(player, currentTeam?.id),
      prisma.$queryRaw<OptaProfile[]>`
        SELECT p."exportedAt", p."matchesPlayed", p."minutesPlayed", p.metrics, t.name AS team, s.year AS season
        FROM "opta_player_seasons" p
        JOIN teams t ON t.id = p."teamId"
        JOIN seasons s ON s.id = p."seasonId"
        JOIN leagues l ON l.id = s."leagueId"
        WHERE l.name = 'Premier League' AND p."playerId" = ${id} AND (${currentTeam?.id ?? null}::int IS NULL OR p."teamId" = ${currentTeam?.id ?? null})
        ORDER BY s.year DESC, p."exportedAt" DESC, p."teamId" ASC LIMIT 1
      `,
    ])
    const providerStats = recorded?.target.stats ?? (!trustedStats && currentTeam
      ? await getPlayerSeasonMetricsForTeam(player.name, currentTeam.name, apiFootballSeasonYear()).catch(() => null)
      : null)
    const positionalStats = trustedStats?.seasonId ? await prisma.playerStats.aggregate({
      where: {
        player: { position: player.position }, dataSource: 'REAL',
        seasonId: trustedStats.seasonId, matchesPlayed: { gt: 5 },
      },
      _avg: {
        xG: true,
        xA: true,
        shotsPer90: true,
        passCompletion: true,
        progressivePasses: true,
        tacklesPer90: true,
        interceptions: true,
        dribblesSuccess: true,
      }
    }) : null
    const response = {
      id: player.id,
      name: player.name,
      pitchApiId: player.pitchApiId ?? undefined,
      footballDataId: player.footballDataId ?? undefined,
      identitySource: player.pitchApiId && !player.footballDataId ? 'pitch-api' : undefined,
      position: player.position,
      dateOfBirth: player.dateOfBirth,
      nationality: player.nationality,
      shirtNumber: player.shirtNumber,
      photo: player.photo,
      currentTeam: currentTeam ? {
        id: currentTeam.id, name: currentTeam.name, shortName: currentTeam.shortName, crest: currentTeam.crest,
      } : null,
      teams: player.teams.map(t => ({
        id: t.team.id,
        name: t.team.name,
        shortName: t.team.shortName,
        crest: t.team.crest,
      })),
      stats: trustedStats ?? (providerStats ? { ...providerStats, dataSource: 'REAL', yellowCards: null, redCards: null } : null),
      statsSource: trustedStats ? 'database' : recorded?.source ?? (providerStats ? 'api-football' : 'unavailable'),
      statsSeason: databaseSeason?.year ?? recorded?.season ?? providerStats?.season ?? null,
      statsCoverage: recorded?.coverage ?? (trustedStats || providerStats ? 'season' : null),
      statsTeam: recorded?.target.team?.name ?? null,
      statsTeamId: recorded?.target.team?.id ?? null,
      optaSeason: opta ? { ...opta, radar: { ...optaComparisonMetrics(opta), dataSource: 'REAL' } } : null,
      positionalAverages: recorded
        ? getPositionalAverages(eligibleSeasonPeers(recorded.cohort, id), player.position === 'GOALKEEPER')
        : positionalStats?._avg ?? null,
    }

    return NextResponse.json(response, {
      headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' },
    })
  } catch {
    logServerError('player_request_failed', { status: 500 })
    return NextResponse.json({ error: 'internal error' }, { status: 500 })
  }
}
