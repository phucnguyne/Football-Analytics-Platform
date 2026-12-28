import { logServerError } from '@/lib/server-logger'
import { premierLeagueMatchWhere } from '@/lib/competition-seasons'
import { NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import { isHistoricalEventMatch, matchCoverageCounts, readMatchCoverage } from '@app/database/src/match-coverage'
import { readPitchFinal, readPitchLive } from '@app/database/src/pitch-api-live'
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
        pitchRefresh: { select: { fixtureKey: true, live: true, final: true } },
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
      saved = { ...historical, ...saved }
    }

    const live = readPitchLive(match, match.pitchRefresh)
    const final = readPitchFinal(match, match.pitchRefresh)
    const liveEvents = live?.events.length ? { source: 'pitch-api', values: live.events } : undefined
    const finalEvents = final?.events?.length ? { source: 'pitch-api', values: final.events } : undefined
    const authoritative = saved.events?.values.length ? saved.events : finalEvents
    const timeline = match.status === 'FINISHED' ? authoritative ?? liveEvents : liveEvents ?? authoritative
    const events = timeline?.values ?? []
    const lineups = saved.lineups?.values.length ? await linkSavedLineups(match, saved.lineups) : []
    const available = events.length > 0 || lineups.length > 0
    return NextResponse.json({
      available, events, lineups, fixtureId: match.apiFootballId,
      source: timeline?.source ?? saved.lineups?.source,
      eventSource: timeline?.source, lineupSource: saved.lineups?.source,
      timelinePending: match.status === 'FINISHED' && !authoritative,
    }, {
      headers: { 'Cache-Control': authoritative && match.status === 'FINISHED'
        ? 'public, s-maxage=60, stale-while-revalidate=300' : 'no-store' },
    })
  } catch {
    logServerError('match_provider_events_failed', { status: 500 })
    return NextResponse.json({ error: 'supplemental details could not be loaded' }, { status: 503 })
  }
}
