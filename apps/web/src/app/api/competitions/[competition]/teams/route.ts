import { logServerError } from '@/lib/server-logger'
import { fetchProvider } from '@/lib/provider-timing'
import { footballDataClubList, isPremierLeaguePayload } from '@app/database/src/football-data-payload'
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import { toTeamResponse } from '@/lib/db-helpers'
import { env } from '@/lib/env'
import { getExternalSeasonQuery } from '@/lib/competition-seasons'
import { resolveCompetitionSeason } from '@/lib/resolve-competition-season'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ competition: string }> }
) {
  const { competition } = await params

  try {
    const selection = await resolveCompetitionSeason(competition, _req.nextUrl.searchParams)
    if ('error' in selection) return NextResponse.json({ error: selection.error }, { status: selection.status })
    const { season, year } = selection

    if (season) {
      const teamSeasons = await prisma.teamSeason.findMany({
        where: { seasonId: season.id },
        include: { team: true },
      })

      if (teamSeasons.length > 0) {
        return NextResponse.json(
          { teams: teamSeasons.map((teamSeason) => toTeamResponse(teamSeason.team)) },
          {
            headers: {
              'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
            },
          },
        )
      }
    }

    try {
      const res = await fetchProvider(
        `${env.FOOTBALL_DATA_API_URL}/competitions/${selection.competition.code}/teams${getExternalSeasonQuery(year)}`,
        {
          redirect: 'error',
          headers: { 'X-Auth-Token': env.FOOTBALL_DATA_API_KEY },
          next: { revalidate: 300 },
        },
      )
      if (!res.ok) {
        return NextResponse.json(
          { error: 'Could not load teams from the football data provider' },
          { status: res.status },
        )
      }
      const parsed = footballDataClubList.safeParse(await res.json())
      if (!parsed.success || !isPremierLeaguePayload(parsed.data.competition) ||
        (year && parsed.data.season && Number(parsed.data.season.startDate.slice(0, 4)) !== year)) {
        return NextResponse.json({ error: 'Unexpected competition from football data provider' }, { status: 502 })
      }
      return NextResponse.json({ teams: parsed.data.teams.map(team => toTeamResponse({
        id: team.id, name: team.name, shortName: team.shortName ?? team.tla ?? team.name,
        crest: team.crest ?? null, founded: team.founded ?? null, venue: team.venue ?? null,
      })) }, {
        headers: {
          'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
        },
      })
    } catch {
      logServerError('competition_teams_provider_failed', { status: 500 })
      return NextResponse.json({ error: 'internal error' }, { status: 500 })
    }
  } catch {
    logServerError('competition_teams_failed', { status: 500 })
    return NextResponse.json({ error: 'internal error' }, { status: 500 })
  }
}
