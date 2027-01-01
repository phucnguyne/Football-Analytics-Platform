import { logServerError } from '@/lib/server-logger'
import { fetchProvider } from '@/lib/provider-timing'
import { footballDataMatches, isPremierLeaguePayload } from '@app/database/src/football-data-payload'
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
    // The active Premier League season spans two calendar years.
    if (
      code === 'PL' && selection.requested && !season?.isCurrent &&
      seasonYear !== undefined &&
      seasonYear < new Date().getUTCFullYear()
    ) {
      let knownTeams: { id: number; name: string; shortName: string; crest: string | null }[] = []
      try {
        knownTeams = await prisma.team.findMany({
          select: { id: true, name: true, shortName: true, crest: true },
        })
      } catch {
        logServerError('historical_matches_team_lookup_failed', { status: 500 })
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

    const res = await fetchProvider(
      `${env.FOOTBALL_DATA_API_URL}/competitions/${code}/matches${getExternalSeasonQuery(seasonYear)}`,
      {
        redirect: 'error',
        headers: { 'X-Auth-Token': env.FOOTBALL_DATA_API_KEY },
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
        } catch {
          logServerError('historical_matches_fallback_failed', { status: 500 })
        }
      }

      return NextResponse.json(
        { error: 'Could not load matches from the football data provider' },
        { status: res.status },
      )
    }
    const data = footballDataMatches.safeParse(await res.json())
    if (!data.success || !isPremierLeaguePayload(data.data.competition) ||
      (seasonYear && data.data.matches.some(match => match.season && Number(match.season.startDate.slice(0, 4)) !== seasonYear))) {
      return NextResponse.json({ error: 'Unexpected match list from provider' }, { status: 502 })
    }
    return NextResponse.json({ matches: data.data.matches, source: 'football-data.org' }, {
      headers: {
        'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300',
      },
    })
  } catch {
    logServerError('competition_matches_failed', { status: 500 })
    return NextResponse.json({ error: 'internal error' }, { status: 500 })
  }
}
