import { NextRequest, NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import { toMatchResponse } from '@/lib/db-helpers'
import { env } from '@/lib/env'
import { getExternalSeasonQuery } from '@/lib/competition-seasons'
import { resolveCompetitionSeason } from '@/lib/resolve-competition-season'
import { getHistoricalPremierLeagueMatches } from '@/lib/football-data-uk'

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ competition: string }> }
) {
  const { competition } = await params

  try {
    const selection = await resolveCompetitionSeason(competition, req.nextUrl.searchParams)
    if ('error' in selection) return NextResponse.json({ error: selection.error }, { status: selection.status })
    const { season, year: seasonYear } = selection
    const code = selection.competition.code
    if (
      code === 'PL' && selection.requested &&
      seasonYear !== undefined &&
      seasonYear < new Date().getUTCFullYear()
    ) {
      let knownTeams: { id: number; name: string; shortName: string; crest: string | null }[] = []
      try {
        knownTeams = await prisma.team.findMany({
          select: { id: true, name: true, shortName: true, crest: true },
        })
      } catch (error) {
        console.warn('Could not load team details for historical matches:', error)
      }

      const historicalMatches = await getHistoricalPremierLeagueMatches(
        seasonYear,
        knownTeams,
      )
      if (historicalMatches.length > 0) {
        return NextResponse.json(
          { matches: historicalMatches, source: 'football-data.co.uk' },
          {
            headers: {
              'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
            },
          },
        )
      }
    }

    if (season) {
      const matches = await prisma.match.findMany({
        where: { seasonId: season.id, leagueId: season.leagueId },
        include: {
          homeTeam: true,
          awayTeam: true,
          score: true,
          league: true,
        },
        orderBy: { utcDate: 'asc' },
      })

      if (matches.length > 0) {
        return NextResponse.json(
          { matches: matches.map(toMatchResponse) },
          {
            headers: {
              'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300',
            },
          },
        )
      }
    }

    const res = await fetch(
      `${env.FOOTBALL_DATA_API_URL}/competitions/${code}/matches${getExternalSeasonQuery(seasonYear)}`,
      {
        redirect: "error",        headers: { 'X-Auth-Token': env.FOOTBALL_DATA_API_KEY },
        next: { revalidate: 60 },
      },
    )
    if (!res.ok) {
      if (code === 'PL' && seasonYear) {
        try {
          const knownTeams = await prisma.team.findMany({
            select: { id: true, name: true, shortName: true, crest: true },
          })
          const matches = await getHistoricalPremierLeagueMatches(seasonYear, knownTeams)
          if (matches.length > 0) {
            return NextResponse.json(
              { matches, source: 'football-data.co.uk' },
              {
                headers: {
                  'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
                },
              },
            )
          }
        } catch (fallbackError) {
          console.warn('Historical Premier League matches fallback failed:', fallbackError)
        }
      }

      return NextResponse.json(
        { error: 'Could not load matches from the football data provider' },
        { status: res.status },
      )
    }
    return NextResponse.json(await res.json(), {
      headers: {
        'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300',
      },
    })
  } catch (error) {
    console.error('Error fetching competition matches:', error)
    return NextResponse.json({ error: 'internal error' }, { status: 500 })
  }
}
