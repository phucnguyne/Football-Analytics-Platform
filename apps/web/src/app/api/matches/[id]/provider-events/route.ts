import { premierLeagueMatchWhere } from '@/lib/competition-seasons'
import { NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import { isHistoricalEventMatch, matchCoverageCounts, readMatchCoverage } from '@app/database/src/match-coverage'
import { saveMatchCoverage } from '@app/database/src/save-match-coverage'
import { loadStatsBombCoverage } from '@/lib/statsbomb-match-coverage'
import { linkSavedLineups } from '@/lib/lineup-profiles'

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const matchId = Number((await params).id)
  if (!Number.isSafeInteger(matchId) || matchId <= 0) return NextResponse.json({ error: 'invalid id' }, { status: 400 })

  try {
    const match = await prisma.match.findUnique({
      where: { id: matchId, ...premierLeagueMatchWhere },
      select: {
        id: true, apiFootballId: true, rawData: true, utcDate: true, status: true,
        homeTeam: { select: { id: true, name: true, shortName: true } },
        awayTeam: { select: { id: true, name: true, shortName: true } },
        score: { select: { homeTeamGoals: true, awayTeamGoals: true } },
      },
    })
    if (!match) return NextResponse.json({ error: 'match not found' }, { status: 404 })

    let saved = readMatchCoverage(match.rawData)
    const fields = matchCoverageCounts(saved)
    // Keep the open-data archive usable for fixtures imported before coverage was stored.
    if (match.status === 'FINISHED' && isHistoricalEventMatch(match.rawData) && (!fields.events || !fields.lineups)) {
      const historical = await loadStatsBombCoverage(match)
      if (Object.keys(historical).length) {
        await saveMatchCoverage(prisma, match, historical, true).catch(() => 0)
        saved = { ...historical, ...saved }
      }
    }

    const events = saved.events?.values ?? []
    const lineups = saved.lineups?.values.length ? await linkSavedLineups(match, saved.lineups) : []
    const available = events.length > 0 || lineups.length > 0
    return NextResponse.json({
      available, events, lineups, fixtureId: match.apiFootballId,
      source: saved.events?.source ?? saved.lineups?.source,
      eventSource: saved.events?.source, lineupSource: saved.lineups?.source,
    }, {
      headers: { 'Cache-Control': available && match.status === 'FINISHED'
        ? 'public, s-maxage=60, stale-while-revalidate=300' : 'no-store' },
    })
  } catch (error) {
    console.error('Error loading supplemental match details:', error)
    return NextResponse.json({ error: 'supplemental details could not be loaded' }, { status: 503 })
  }
}
