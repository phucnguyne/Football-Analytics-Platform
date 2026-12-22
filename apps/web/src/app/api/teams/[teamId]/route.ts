import { currentPremierLeagueTeamWhere, premierLeagueTeamWhere, premierLeagueWhere, isPremierLeagueClub } from '@/lib/competition-seasons'
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import type { Position } from '@app/database'
import { toTeamResponse } from '@/lib/db-helpers'
import { env } from '@/lib/env'
import { isPlaceholderPlayerName } from '@/lib/data-source'
import { nameKey, resolveOfficialRosterIds } from '@app/database/src/player-identities'
import { sameTeam } from '@app/database/src/match-coverage'
import { appointmentStart, completeCoachProfile, readCoachProfile } from '@/lib/coach-profile'
import {
  apiFootballPlayerNameMatches,
  getApiFootballLeagueId,
  getApiFootballTeamAndSquad,
} from '@/lib/api-football'
import type { FootballDataPerson, FootballDataTeamDetail } from '@/types/TypesBarrel'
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
      const res = await fetch(
        `${env.FOOTBALL_DATA_API_URL}/teams/${teamId}`,
        {
          redirect: "error",          headers: { 'X-Auth-Token': env.FOOTBALL_DATA_API_KEY },
          next: { revalidate: 3600 },
        }
      )
      if (!res.ok) return NextResponse.json({ error: 'upstream error' }, { status: res.status })
      const data: FootballDataTeamDetail = await res.json()
      if (data.id !== id || !isPremierLeagueClub(data)) return NextResponse.json({ error: 'team not found' }, { status: 404 })
      const coach = completeCoachProfile(id, data.coach)
      const apiTeam = await getApiFootballTeamAndSquad(data.name, undefined, getApiFootballLeagueId('PL'), coach).catch(() => null)
      return NextResponse.json({ ...data, runningCompetitions: data.runningCompetitions?.filter(({ code }) => code === 'PL'),
        coach: await premierLeagueCoach(completeCoachProfile(id, data.coach, apiTeam?.coach), data) })
    }

    // Retain historical EPL club profiles without exposing their current non-EPL squads.
    if (!team.seasons.length) return NextResponse.json({ ...toTeamResponse(team), coach: null, squad: [] })

    const knownPlayers = team.players.filter(({ player }) => !isPlaceholderPlayerName(player.name))
    const dbPlayers = knownPlayers.map(({ player }) => player)
    const localByOfficialId = new Map(dbPlayers.filter(player => player.footballDataId != null).map(player => [player.footballDataId, player.id]))
    const needsLiveSquad = !knownPlayers.length || knownPlayers.length !== team.players.length

    // Read the primary coach and squad, then reconcile dated appointments.
    let externalData: FootballDataTeamDetail | null = null
    try {
      const res = await fetch(
        `${env.FOOTBALL_DATA_API_URL}/teams/${teamId}`,
        {
          redirect: "error",          headers: { 'X-Auth-Token': env.FOOTBALL_DATA_API_KEY },
          next: { revalidate: 3600 },
        }
      )
      if (res.ok) {
        const data: FootballDataTeamDetail = await res.json()
        if (data.id === id && (isPremierLeagueClub(data) || !data.runningCompetitions?.length)) externalData = data
      }
    } catch {
      console.warn(`[TeamRoute] Could not reach football-data for team ${teamId}`)
    }

    const stored = team.profileSnapshot && typeof team.profileSnapshot === 'object' && !Array.isArray(team.profileSnapshot)
      ? team.profileSnapshot : {}
    const savedCoach = readCoachProfile(team.coachProfile)
    const syncedCoach = readCoachProfile(stored.coach)
    const previousCoach = !savedCoach || appointmentStart(syncedCoach) > appointmentStart(savedCoach) ? syncedCoach : savedCoach
    const primaryCoach = externalData?.coach ?? syncedCoach
    const externalSquad: FootballDataPerson[] = externalData?.squad ?? externalData?.players ?? []
    const playerPhotos = new Map(dbPlayers.map((player) => [player.id, player.photo]))
    const apiTeam = await getApiFootballTeamAndSquad(
      team.name, undefined, getApiFootballLeagueId('PL'), completeCoachProfile(id, primaryCoach, undefined, previousCoach),
    ).catch(() => null)
    const coach = await premierLeagueCoach(completeCoachProfile(id, primaryCoach, apiTeam?.coach, previousCoach), team)
    if (coach) {
      // Preserve the latest dated appointment when either provider is temporarily unavailable.
      const previous = team.coachProfile == null ? null : JSON.stringify(team.coachProfile)
      const updated = JSON.stringify(coach)
      await prisma.$executeRaw`
        UPDATE teams SET "coachProfile" = ${updated}::jsonb
        WHERE id = ${id} AND "coachProfile" IS NOT DISTINCT FROM ${previous}::jsonb
          AND "coachProfile" IS DISTINCT FROM ${updated}::jsonb
      `.catch(() => undefined)
    }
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

    // If DB has placeholder names, upsert real names from external API in background
    if (!team.profileFetchedAt && needsLiveSquad && externalSquadWithPhotos.length > 0) {
      // Fire-and-forget upsert so future requests use real names
      upsertSquadInBackground(id, externalSquadWithPhotos).catch(err =>
        console.warn('[TeamRoute] Background squad upsert failed:', err)
      )
    }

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
      website: externalData?.website ?? (typeof stored.website === 'string' ? stored.website : null),
      coach,
      clubColors: externalData?.clubColors ?? (typeof stored.clubColors === 'string' ? stored.clubColors : null),
      homeStadium: apiTeam?.stadium,
      squad: officialSquad.length > 0 ? [...officialSquad, ...supplementalSquad] : dbSquad,
    })
  } catch (error) {
    console.error('Error fetching team:', error)
    return NextResponse.json({ error: 'internal error' }, { status: 500 })
  }
}

/** Upsert real player names from football-data.org squad into the DB */
async function upsertSquadInBackground(teamId: number, squad: FootballDataPerson[]) {
  for (const p of squad) {
    if (!p.id || !p.name) continue
    const positionMap: Record<string, Position> = {
      Goalkeeper: 'GOALKEEPER', Defender: 'DEFENDER', Defence: 'DEFENDER',
      Midfielder: 'MIDFIELDER', Midfield: 'MIDFIELDER', Forward: 'FORWARD',
      Offence: 'FORWARD',
    }
    const position = positionMap[p.position ?? ''] ?? 'MIDFIELDER'

    try {
      await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(1725304)`
        const ids = await resolveOfficialRosterIds(tx, [{ teamId, player: { id: p.id, name: p.name, position,
          dateOfBirth: p.dateOfBirth ? new Date(p.dateOfBirth) : null } }])
        const localId = ids.get(p.id) ?? p.id
        await tx.player.upsert({
          where: { id: localId },
          update: {
            name: p.name,
            nationality: p.nationality ?? null,
            dateOfBirth: p.dateOfBirth ? new Date(p.dateOfBirth) : null,
            photo: p.photo ?? undefined,
            shirtNumber: p.shirtNumber ?? null,
          },
          create: {
            id: localId,
            name: p.name,
            position,
            nationality: p.nationality ?? null,
            dateOfBirth: p.dateOfBirth ? new Date(p.dateOfBirth) : null,
            photo: p.photo ?? null,
            shirtNumber: p.shirtNumber ?? null,
          },
        })
        const existing = await tx.playerTeam.findFirst({
          where: { playerId: localId, teamId, to: null },
          select: { id: true },
        })
        if (existing) {
          await tx.playerTeam.update({
            where: { id: existing.id },
            data: { shirtNumber: p.shirtNumber ?? null, rosterCurrent: true },
          })
        } else {
          await tx.playerTeam.create({
            data: { playerId: localId, teamId, shirtNumber: p.shirtNumber ?? null },
          })
        }
      })
    } catch (e) {
      // Non-fatal: log and continue to next player
      console.warn(`[TeamRoute] Could not upsert player ${p.id} (${p.name}):`, e)
    }
  }
}
