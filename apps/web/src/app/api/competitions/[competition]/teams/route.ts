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
      const res = await fetch(
        `${env.FOOTBALL_DATA_API_URL}/competitions/${selection.competition.code}/teams${getExternalSeasonQuery(year)}`,
        {
          redirect: "error",          headers: { 'X-Auth-Token': env.FOOTBALL_DATA_API_KEY },
          next: { revalidate: 300 },
        },
      )
      if (!res.ok) {
        return NextResponse.json(
          { error: 'Could not load teams from the football data provider' },
          { status: res.status },
        )
      }
      return NextResponse.json(await res.json(), {
        headers: {
          'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
        },
      })
    } catch (error) {
      console.error(`Error fetching teams for competition ${competition}:`, error)
      return NextResponse.json({ error: 'internal error' }, { status: 500 })
    }
  } catch (error) {
    console.error('Error fetching teams:', error)
    return NextResponse.json({ error: 'internal error' }, { status: 500 })
  }
}
