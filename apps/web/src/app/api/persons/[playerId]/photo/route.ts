import { isPremierLeaguePerson } from '@/lib/resolve-competition-season'
import { currentPremierLeagueTeamWhere, premierLeaguePlayerWhere } from '@/lib/competition-seasons'
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import { findVerifiedApiFootballPlayerId, getApiFootballPlayerId } from '@/lib/api-football'
import { isPlaceholderPlayerName } from '@/lib/data-source'
import { env } from '@/lib/env'
import { apiFootballPlayerPhoto, playerPhotoSource } from '@/lib/player-photo'
import { searchPlayers } from '@/services/player.service'
import type { FootballDataPerson } from '@/types/football-data'

type PhotoPlayer = {
  name: string
  photo: string | null
  dateOfBirth?: string
  apiFootballId: number | null
  teamId?: number
}

const photoHosts = new Set(['media.api-sports.io', 'upload.wikimedia.org', 'thumb.wikimedia.org', 'images.football-data.org', 'cdn.pitchapi.dev'])

// Cross-checked with API-Football profiles by name and date of birth.
const verifiedPortraits = new Map([
  [1731, { dateOfBirth: '1999-02-25', apiFootballId: 1622 }], // Gianluigi Donnarumma
  [6451, { dateOfBirth: '1993-11-09', apiFootballId: 2769 }], // Semi Ajayi
])

function storedPhoto(value?: string | null) {
  const source = playerPhotoSource(value)
  if (!source?.startsWith('https://')) return undefined
  return photoHosts.has(new URL(source).hostname) ? source : undefined
}

function unavailablePhoto(): NextResponse {
  const placeholder = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="#e5e7eb"/><circle cx="64" cy="45" r="24" fill="#9ca3af"/><path d="M20 128c2-29 19-44 44-44s42 15 44 44" fill="#9ca3af"/></svg>`
  return new NextResponse(placeholder, {
    headers: {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=600',
    },
  })
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ playerId: string }> }) {
  const { playerId } = await params
  const id = Number(playerId)
  if (!/^[1-9]\d*$/.test(playerId) || !Number.isSafeInteger(id) || id > 2_147_483_647) {
    return NextResponse.json({ error: 'invalid player id' }, { status: 400 })
  }

  try {
    const local = await prisma.player.findUnique({
      where: { id, ...premierLeaguePlayerWhere }, select: {
        name: true, photo: true, dateOfBirth: true, apiFootballId: true,
        teams: { where: { to: null, rosterCurrent: true, team: currentPremierLeagueTeamWhere }, select: { teamId: true }, take: 1,
          orderBy: [{ from: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }] },
      },
    })
    let person: PhotoPlayer | null = local && {
      name: local.name, photo: local.photo, dateOfBirth: local.dateOfBirth?.toISOString().slice(0, 10),
      apiFootballId: local.apiFootballId, teamId: local.teams[0]?.teamId,
    }
    if (!person) {
      const response = await fetch(`${env.FOOTBALL_DATA_API_URL}/persons/${id}`, {
        redirect: 'error', headers: { 'X-Auth-Token': env.FOOTBALL_DATA_API_KEY },
        next: { revalidate: 3600 }, signal: AbortSignal.timeout(4000),
      })
      if (!response.ok) return unavailablePhoto()
      const official = await response.json() as FootballDataPerson & { currentTeam?: { id: number } }
      if (official.id !== id || !official.name?.trim() || !await isPremierLeaguePerson(official)) return unavailablePhoto()
      person = { name: official.name, photo: official.photo ?? null, dateOfBirth: official.dateOfBirth ?? undefined,
        apiFootballId: null, teamId: official.currentTeam?.id }
    }
    if (isPlaceholderPlayerName(person.name)) return unavailablePhoto()

    const mapped = apiFootballPlayerPhoto(person.apiFootballId ?? getApiFootballPlayerId(id))
    const portrait = verifiedPortraits.get(id)
    const verifiedPhoto = portrait && portrait.dateOfBirth === person.dateOfBirth
      ? apiFootballPlayerPhoto(portrait.apiFootballId) : undefined
    let photo = mapped ?? storedPhoto(person.photo) ?? verifiedPhoto
    const requestedTeam = Number(request.nextUrl.searchParams.get('teamId'))
    const teamId = Number.isSafeInteger(requestedTeam) && requestedTeam > 0 && requestedTeam <= 2_147_483_647
      ? requestedTeam : person.teamId
    if (!photo && teamId) {
      const roster = await searchPlayers({ teamId, query: person.name, limit: 100 }).catch(() => null)
      photo = storedPhoto(roster?.data.players?.find((player) => player.id === id)?.photo)
    }
    if (!photo && person.dateOfBirth) {
      photo = apiFootballPlayerPhoto(await findVerifiedApiFootballPlayerId(person.name, person.dateOfBirth))
    }
    return photo ? NextResponse.redirect(photo, {
      headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800' },
    }) : unavailablePhoto()
  } catch {
    return unavailablePhoto()
  }
}
