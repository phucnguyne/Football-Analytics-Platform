import { logServerError } from '@/lib/server-logger'
import { fetchProvider } from '@/lib/provider-timing'
import { currentPremierLeagueTeamWhere, premierLeagueTeamWhere, premierLeagueWhere, isPremierLeagueClub } from '@/lib/competition-seasons'
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import { toTeamResponse } from '@/lib/db-helpers'
import { env } from '@/lib/env'
import { isPlaceholderPlayerName } from '@/lib/data-source'
import { nameKey } from '@app/database/src/player-identities'
import { sameTeam } from '@app/database/src/match-coverage'
import { appointmentStart, completeCoachProfile, readCoachProfile } from '@/lib/coach-profile'
import {
  apiFootballPlayerNameMatches,
  getApiFootballLeagueId,
  getApiFootballTeamAndSquad,
} from '@/lib/api-football'
import { footballDataTeam, publicWebsiteUrl } from '@app/database/src/football-data-payload'
import type { FootballDataCoach } from '@/types/football-data'

async function premierLeagueCoach(coach: FootballDataCoach | null, club: { id: number; name: string; shortName?: string | null }) {
  if (!coach?.career?.length) return coach
  const teams = await prisma.team.findMany({ where: premierLeagueTeamWhere, select: { id: true, name: true, shortName: true } })
  const clubs = [club, ...teams]
  return { ...coach, career: coach.career.flatMap(entry => {
    const match = clubs.find(team => (entry.teamId == null || entry.teamId === team.id) && sameTeam(entry.name, {
      ...team, shortName: team.shortName ?? undefined,
    }))
    return match ? [{ ...entry, teamId: match.id }] : []
  }) }
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ teamId: string }> }
) {
  const { teamId } = await params
  const id = Number(teamId)

  if (!/^[1-9]\d*$/.test(teamId) || !Number.isSafeInteger(id) || id > 2_147_483_647) {
    return NextResponse.json({ error: 'invalid team id' }, { status: 400 })
  }

  try {
    const team = await prisma.team.findUnique({
      where: { id, ...premierLeagueTeamWhere },
      include: {
        seasons: { where: { season: { league: premierLeagueWhere, isCurrent: true } }, select: { seasonId: true } },
        players: {
          where: { to: null, rosterCurrent: true, team: currentPremierLeagueTeamWhere },
          include: { player: true },
        },
      },
    })

    if (!team) {
      // Team not in DB, fallback to external API
      const res = await fetchProvider(
        `${env.FOOTBALL_DATA_API_URL}/teams/${teamId}`,
        {
          redirect: 'error',
          headers: { 'X-Auth-Token': env.FOOTBALL_DATA_API_KEY },
          next: { revalidate: 3600 },
        }
      )
      if (!res.ok) return NextResponse.json({ error: 'upstream error' }, { status: res.status })
      const parsed = footballDataTeam.safeParse(await res.json())
      if (!parsed.success) return NextResponse.json({ error: 'invalid provider team' }, { status: 502 })
      const data = parsed.data
      if (data.id !== id || !isPremierLeagueClub({ runningCompetitions: data.runningCompetitions ?? undefined })) return NextResponse.json({ error: 'team not found' }, { status: 404 })
      const primaryCoach = readCoachProfile(data.coach)
      const coach = completeCoachProfile(id, primaryCoach)
      const apiTeam = await getApiFootballTeamAndSquad(data.name, undefined, getApiFootballLeagueId('PL'), coach).catch(() => null)
      return NextResponse.json({
        ...toTeamResponse({ ...data, shortName: data.shortName ?? data.tla ?? data.name, founded: data.founded ?? null, venue: data.venue ?? null }),
        address: data.address, website: data.website, clubColors: data.clubColors,
        squad: data.squad ?? data.players ?? [], homeStadium: apiTeam?.stadium,
        coach: await premierLeagueCoach(completeCoachProfile(id, primaryCoach, apiTeam?.coach), { ...data, shortName: data.shortName ?? undefined }),
      })
    }

    // Retain historical EPL club profiles without exposing their current non-EPL squads.
    if (!team.seasons.length) return NextResponse.json({ ...toTeamResponse(team), coach: null, squad: [] })

    const knownPlayers = team.players.filter(({ player }) => !isPlaceholderPlayerName(player.name))
    const dbPlayers = knownPlayers.map(({ player }) => player)
    const localByOfficialId = new Map(dbPlayers.filter(player => player.footballDataId != null).map(player => [player.footballDataId, player.id]))
    const needsLiveSquad = !knownPlayers.length || knownPlayers.length !== team.players.length

    // Read the primary coach and squad, then reconcile dated appointments.
    let externalData: ReturnType<typeof footballDataTeam.parse> | null = null
    if (!team.profileFetchedAt || needsLiveSquad) try {
      const res = await fetchProvider(
        `${env.FOOTBALL_DATA_API_URL}/teams/${teamId}`,
        {
          redirect: 'error',
          headers: { 'X-Auth-Token': env.FOOTBALL_DATA_API_KEY },
          next: { revalidate: 3600 },
        }
      )
      if (res.ok) {
        const parsed = footballDataTeam.safeParse(await res.json())
        if (parsed.success && parsed.data.id === id && (
          isPremierLeagueClub({ runningCompetitions: parsed.data.runningCompetitions ?? undefined }) || !parsed.data.runningCompetitions?.length
        )) externalData = parsed.data
      }
    } catch {
      logServerError('team_provider_unavailable', { status: 503 })
    }

    const stored = team.profileSnapshot && typeof team.profileSnapshot === 'object' && !Array.isArray(team.profileSnapshot)
      ? team.profileSnapshot : {}
    const savedCoach = readCoachProfile(team.coachProfile)
    const syncedCoach = readCoachProfile(stored.coach)
    const previousCoach = !savedCoach || appointmentStart(syncedCoach) > appointmentStart(savedCoach) ? syncedCoach : savedCoach
    const primaryCoach = readCoachProfile(externalData?.coach) ?? syncedCoach
    const externalSquad = externalData?.squad ?? externalData?.players ?? []
    const playerPhotos = new Map(dbPlayers.map((player) => [player.id, player.photo]))
    const apiTeam = await getApiFootballTeamAndSquad(
      team.name, undefined, getApiFootballLeagueId('PL'), completeCoachProfile(id, primaryCoach, undefined, previousCoach),
    ).catch(() => null)
    const coach = await premierLeagueCoach(completeCoachProfile(id, primaryCoach, apiTeam?.coach, previousCoach), team)
    const apiSquad = apiTeam?.players
    const externalSquadWithPhotos = externalSquad.map((player) => {
      const apiPlayer = apiSquad?.find((candidate) =>
        apiFootballPlayerNameMatches(candidate.name, player.name),
      )
      return {
        ...player,
        photo: apiPlayer?.photo ?? player.photo ?? playerPhotos.get(localByOfficialId.get(player.id) ?? player.id) ?? null,
      }
    })

    const dbSquad = knownPlayers.map(pt => ({
      id: pt.player.id,
      name: pt.player.name,
      position: pt.player.position,
      photo: (pt.player.pitchApiId ? pt.player.photo : null) ?? apiSquad?.find((player) =>
        apiFootballPlayerNameMatches(player.name, pt.player.name),
      )?.photo ?? pt.player.photo,
      dateOfBirth: pt.player.dateOfBirth?.toISOString()?.split('T')[0] ?? null,
      nationality: pt.player.nationality,
      shirtNumber: pt.shirtNumber ?? pt.player.shirtNumber,
    }))
    const officialSquad = externalSquadWithPhotos.map(player => ({ ...player, id: localByOfficialId.get(player.id) ?? player.id }))
    const officialIds = new Set(officialSquad.map(player => player.id))
    const officialNames = new Set(officialSquad.map(player => nameKey(player.name)))
    const pitchOnlyIds = new Set(dbPlayers.filter(player => player.pitchApiId && player.footballDataId == null).map(player => player.id))
    const supplementalSquad = dbSquad.filter(player => pitchOnlyIds.has(player.id) && !officialIds.has(player.id) && !officialNames.has(nameKey(player.name)))

    return NextResponse.json({
      ...toTeamResponse(team),
      name: externalData?.name ?? team.name,
      shortName: externalData?.shortName ?? team.shortName,
      crest: externalData?.crest ?? team.crest ?? null,
      founded: externalData?.founded ?? team.founded,
      venue: externalData?.venue ?? team.venue,
      address: externalData?.address ?? (typeof stored.address === 'string' ? stored.address : null),
      website: externalData?.website ?? publicWebsiteUrl(typeof stored.website === 'string' ? stored.website : null),
      coach,
      clubColors: externalData?.clubColors ?? (typeof stored.clubColors === 'string' ? stored.clubColors : null),
      homeStadium: apiTeam?.stadium,
      squad: officialSquad.length > 0 ? [...officialSquad, ...supplementalSquad] : dbSquad,
    }, { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=1800' } })
  } catch {
    logServerError('team_request_failed', { status: 500 })
    return NextResponse.json({ error: 'internal error' }, { status: 500 })
  }
}
