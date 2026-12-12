import { NextRequest, NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import type { PlayerOptaSeason } from '@app/database'
import { env } from '@/lib/env'
import { getPlayerSeasonMetricsForTeam, apiFootballSeasonYear } from '@/lib/api-football'
import { isPlaceholderPlayerName } from '@/lib/data-source'
import { eligibleSeasonPeers, getPositionalAverages, getRecordedPlayerSeason, optaComparisonMetrics } from '@/lib/player-seasons'
import { getLineupPlayerProfile } from '@/lib/lineup-profiles'

type OptaProfile = Pick<PlayerOptaSeason, 'exportedAt' | 'matchesPlayed' | 'minutesPlayed' | 'metrics'> & {
  team: string
  season: number
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ playerId: string }> }
) {
  const { playerId } = await params
  const id = Number(playerId)
  const identityOnly = req.nextUrl.searchParams.get('view') === 'identity'

  try {
    if (playerId.startsWith('lineup-')) {
      const profile = await getLineupPlayerProfile(playerId)
      return profile ? NextResponse.json(profile, {
        headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' },
      }) : NextResponse.json({ error: 'not found' }, { status: 404 })
    }
    if (!Number.isSafeInteger(id) || id <= 0) return NextResponse.json({ error: 'invalid id' }, { status: 400 })

    const player = await prisma.player.findUnique({
      where: { id },
      include: {
        teams: {
          include: { team: true },
          orderBy: [{ to: { sort: 'desc', nulls: 'first' } }, { from: { sort: 'desc', nulls: 'last' } }],
        },
        stats: !identityOnly,
      }
    })

    if (!player) {
      // Proxy to upstream if not found in our DB
      const res = await fetch(
        `${env.FOOTBALL_DATA_API_URL}/persons/${playerId}`,
        { headers: { 'X-Auth-Token': env.FOOTBALL_DATA_API_KEY }, redirect: 'error' }
      )
      if (!res.ok) return NextResponse.json({ error: 'not found' }, { status: res.status })
      return NextResponse.json(await res.json())
    }
    if (isPlaceholderPlayerName(player.name)) {
      return NextResponse.json({ error: 'not found' }, { status: 404 })
    }
    if (identityOnly) {
      const team = player.teams[0]?.team
      return NextResponse.json({
        id: player.id, name: player.name, position: player.position, photo: player.photo,
        team: team ? { id: team.id, name: team.name, shortName: team.shortName, crest: team.crest } : null,
      }, { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' } })
    }

    const trustedStats = player.stats?.dataSource === 'REAL' ? player.stats : null
    const currentTeam = player.teams.find(({ to }) => to === null)?.team
    const [recorded, [opta]] = await Promise.all([
      trustedStats ? null : getRecordedPlayerSeason(player, currentTeam?.id),
      prisma.$queryRaw<OptaProfile[]>`
        SELECT p."exportedAt", p."matchesPlayed", p."minutesPlayed", p.metrics, t.name AS team, s.year AS season
        FROM "opta_player_seasons" p
        JOIN teams t ON t.id = p."teamId"
        JOIN seasons s ON s.id = p."seasonId"
        WHERE p."playerId" = ${id} AND (${currentTeam?.id ?? null}::int IS NULL OR p."teamId" = ${currentTeam?.id ?? null})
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
    const databaseSeason = trustedStats?.seasonId
      ? await prisma.season.findUnique({ where: { id: trustedStats.seasonId }, select: { year: true } })
      : null

    const response = {
      id: player.id,
      name: player.name,
      position: player.position,
      dateOfBirth: player.dateOfBirth,
      nationality: player.nationality,
      shirtNumber: player.shirtNumber,
      photo: player.photo,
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
  } catch (error) {
    console.error('Error fetching player:', error)
    return NextResponse.json({ error: 'internal error' }, { status: 500 })
  }
}
