import { logServerError } from '@/lib/server-logger'
import { footballDataPerson } from '@app/database/src/football-data-payload'
import { fetchProvider } from '@/lib/provider-timing'
import { isPremierLeaguePerson } from '@/lib/resolve-competition-season'
import { currentPremierLeagueTeamWhere, premierLeagueMatchWhere, premierLeaguePlayerWhere } from '@/lib/competition-seasons'
import { NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import type { Prisma } from '@app/database'
import { getFixturePlayerPerformance, resolveApiFootballFixtureId, resolveApiFootballPlayerId } from '@/lib/api-football'
import { isPlaceholderPlayerName } from '@/lib/data-source'
import { env } from '@/lib/env'
import type { FormMatch } from '@/lib/player-analytics'
import { readStatsBombEvents } from '@/lib/statsbomb'
import { selectVerifiedShots, type RecordedShots } from '@app/database/src/match-coverage'
import { readPitchFinal } from '@app/database/src/pitch-api-live'

type FormSource = NonNullable<FormMatch['ratingSource']> | 'statsbomb-open-data' | RecordedShots['source']
const matchSources = { SOCCER_DATA: 'soccer-data', HIGHLIGHTLY: 'highlightly', API_FOOTBALL: 'api-football' } as const
const formFields = ['goals', 'assists', 'xG', 'xA', 'keyPasses', 'tackles'] as const

function average(values: number[]) {
  return values.length ? Number((values.reduce((total, value) => total + value, 0) / values.length).toFixed(2)) : null
}

function formResponse(matches: FormMatch[], sources: FormSource[]) {
  const lastFive = matches.slice(-5)
  const ratings = matches.flatMap(({ rating }) => rating === null ? [] : [rating])
  const window = Math.min(3, Math.floor(matches.length / 2))
  const ratingSource = matches.at(-1)?.ratingSource
  const comparable = (rows: FormMatch[]) => rows.flatMap(({ rating, ratingSource: source }) =>
    source === ratingSource && rating !== null ? [rating] : [])
  const recent = comparable(matches.slice(-window))
  const previous = comparable(matches.slice(-window * 2, -window))
  const difference = ratingSource && recent.length >= 2 && previous.length >= 2
    ? Number((average(recent)! - average(previous)!).toFixed(2)) : null
  const total = (key: 'goals' | 'assists') =>
    lastFive.length && lastFive.every((match) => match[key] !== null)
      ? lastFive.reduce((sum, match) => sum + (match[key] ?? 0), 0) : null

  return NextResponse.json({
    matches,
    summary: {
      avgRating: average(ratings),
      trend: difference === null ? null : difference > 0.2 ? 'UP' : difference < -0.2 ? 'DOWN' : 'STABLE',
      last5Rating: average(lastFive.flatMap(({ rating }) => rating === null ? [] : [rating])),
      totalGoalsLast5: total('goals'),
      totalAssistsLast5: total('assists'),
    },
    source: sources.length > 1 ? 'mixed' : sources[0] ?? 'unavailable',
    sources,
  })
}

export async function GET(_request: Request, { params }: { params: Promise<{ playerId: string }> }) {
  const id = Number((await params).playerId)
  if (!Number.isSafeInteger(id) || id <= 0) {
    return NextResponse.json({ error: 'invalid id' }, { status: 400 })
  }

  try {
    const player = await prisma.player.findUnique({
      where: { id, ...premierLeaguePlayerWhere },
      select: { name: true, apiFootballId: true, teams: { where: { to: null, rosterCurrent: true, team: currentPremierLeagueTeamWhere }, select: { teamId: true } } },
    })
    if (player && isPlaceholderPlayerName(player.name)) {
      return NextResponse.json({ error: 'player not found' }, { status: 404 })
    }

    let playerName = player?.name
    const teamIds = player?.teams.map(({ teamId }) => teamId) ?? []
    if (!playerName) {
      const upstream = await fetchProvider(`${env.FOOTBALL_DATA_API_URL}/persons/${id}`, {
        headers: { 'X-Auth-Token': env.FOOTBALL_DATA_API_KEY }, redirect: 'error',
        next: { revalidate: 3600 }, signal: AbortSignal.timeout(5000),
      })
      if (upstream.status === 404) return NextResponse.json({ error: 'player not found' }, { status: 404 })
      if (!upstream.ok) return NextResponse.json({ error: 'player provider unavailable' }, { status: 502 })
      const parsed = footballDataPerson.safeParse(await upstream.json())
      if (!parsed.success || parsed.data.id !== id || !await isPremierLeaguePerson(parsed.data)) return NextResponse.json({ error: 'player not found' }, { status: 404 })
      const person = parsed.data
      playerName = person.name
      if (person.currentTeam?.id) teamIds.push(person.currentTeam.id)
    }
    if (!playerName) return formResponse([], [])
    const details = {
      id: true, utcDate: true,
      homeTeam: { select: { id: true, name: true, shortName: true, crest: true } },
      awayTeam: { select: { id: true, name: true, shortName: true, crest: true } },
      score: { select: { homeTeamGoals: true, awayTeamGoals: true, winner: true } },
    } as const
    const where = { playerId: id, minutes: { gt: 0 }, match: { ...premierLeagueMatchWhere, status: 'FINISHED' as const } }
    const include = { match: { select: details } }
    const orderBy = [{ match: { utcDate: 'desc' as const } }, { matchId: 'desc' as const }]
    const [legacy, soccerData] = await Promise.all([
      prisma.playerMatchStat.findMany({ where, include, orderBy: [...orderBy, { source: 'asc' }], take: 20 }),
      prisma.soccerDataPlayerMatchStat.findMany({ where, include, orderBy, take: 10 }),
    ])
    const recorded = [...soccerData.map(row => ({ ...row, source: 'SOCCER_DATA' as const })), ...legacy]
      .sort((a, b) => +b.match.utcDate - +a.match.utcDate || b.matchId - a.matchId)
    const byMatch = new Map<number, typeof recorded>()
    for (const row of recorded) {
      if (row.teamId !== row.match.homeTeam.id && row.teamId !== row.match.awayTeam.id) continue
      const rows = byMatch.get(row.match.id)
      if (rows) rows.push(row)
      else byMatch.set(row.match.id, [row])
    }
    const sources = new Set<FormSource>()
    const storedForm = [...byMatch.values()].slice(0, 10).reverse().map((rows): FormMatch => {
      const { match, teamId, minutes, source } = rows[0]
      const sameTeam = rows.filter((row) => row.teamId === teamId)
      const rated = sameTeam.find((row) => row.rating != null)
      sources.add(matchSources[source])
      if (rated) sources.add(matchSources[rated.source])
      const metrics = Object.fromEntries(formFields.map((field) => {
        const row = sameTeam.find((entry) => entry[field] != null)
        if (row) sources.add(matchSources[row.source])
        return [field, row?.[field] ?? null]
      })) as Pick<FormMatch, (typeof formFields)[number]>
      const noAttempts = sameTeam.some((row) => row.shots === 0) && !sameTeam.some((row) => (row.shots ?? 0) > 0)
      return {
        ...matchDetails(match, teamId === match.homeTeam.id), minutes, rating: rated?.rating ?? null,
        ratingSource: rated ? matchSources[rated.source] : undefined, ...metrics,
        xG: metrics.xG ?? (noAttempts ? 0 : null),
      }
    })
    if (storedForm.length) {
      const missing = storedForm.filter((match) => match.xG === null || match.goals === null || match.assists === null)
      const evidence = missing.length ? await prisma.match.findMany({
        where: { id: { in: missing.map(({ matchId }) => matchId) } },
        select: {
          ...details, status: true, rawData: true, pitchRefresh: { select: { fixtureKey: true, live: true, final: true } },
          events: {
            where: { type: { in: ['GOAL', 'PENALTY_GOAL', 'OWN_GOAL'] }, OR: [{ analyticsSource: null }, { analyticsSource: 'REAL' }] },
            select: { type: true, team: true, playerId: true, relatedPlayerId: true },
          },
        },
      }) : []
      const evidenceById = new Map(evidence.map((match) => [match.id, match]))
      for (const entry of missing) {
        const match = evidenceById.get(entry.matchId)
        if (!match) continue
        const teamId = entry.isHome ? match.homeTeam.id : match.awayTeam.id
        const teamScore = entry.isHome ? match.score?.homeTeamGoals : match.score?.awayTeamGoals
        const teamEvents = match.events.filter((event) => event.team === (entry.isHome ? 'HOME' : 'AWAY'))
        const goals = teamEvents.filter((event) => event.type !== 'OWN_GOAL')
        const complete = teamEvents.length === teamScore
        const creditedGoals = goals.filter((event) => event.playerId === id).length
        const creditedAssists = goals.filter((event) => event.relatedPlayerId === id).length
        if (entry.goals === null && (teamScore === 0 || (complete && goals.every((goal) => goal.playerId != null)))) {
          entry.goals = creditedGoals
        }
        if (entry.assists === null && (teamScore === 0 || (complete && creditedAssists > 0))) entry.assists = creditedAssists
        if (entry.xG !== null) continue
        const shotMap = selectVerifiedShots(match) ?? readPitchFinal(match, match.pitchRefresh)?.shots
        const sideShots = shotMap?.values.filter((shot) => shot.teamId === teamId)
        const shots = sideShots?.filter((shot) => shot.playerId === id)
        if (shotMap && sideShots?.length && sideShots.every((shot) => shot.playerId != null) &&
            shots?.every((shot) => shot.xG !== null)) {
          entry.xG = Number(shots.reduce((sum, shot) => sum + (shot.xG ?? 0), 0).toFixed(2))
          sources.add(shotMap.source)
        }
      }
      return formResponse(storedForm, [...sources])
    }

    const matches = await prisma.match.findMany({
      where: {
        ...premierLeagueMatchWhere,
        status: 'FINISHED',
        OR: [
          { lineups: { some: { playerId: id } } },
          { homeTeamId: { in: teamIds } },
          { awayTeamId: { in: teamIds } },
        ],
      },
      select: {
        ...details, rawData: true, apiFootballId: true,
        lineups: { where: { playerId: id }, select: { teamId: true }, take: 1 },
      },
      orderBy: [{ utcDate: 'desc' }, { id: 'desc' }],
      take: 10,
    })
    const providerId = matches.length
      ? await resolveApiFootballPlayerId(id, playerName, player?.apiFootballId).catch(() => null)
      : null

    function matchDetails(match: Prisma.MatchGetPayload<{ select: typeof details }>, isHome: boolean) {
      const opponent = isHome ? match.awayTeam : match.homeTeam
      const score = match.score
      const winner = score?.winner
      const result: FormMatch['result'] = winner === 'DRAW' ? 'D' :
        winner === 'HOME' ? (isHome ? 'W' : 'L') :
        winner === 'AWAY' ? (isHome ? 'L' : 'W') :
        score ? score.homeTeamGoals === score.awayTeamGoals ? 'D' :
          (score.homeTeamGoals > score.awayTeamGoals) === isHome ? 'W' : 'L' : null
      return {
        matchId: match.id,
        date: match.utcDate.toISOString().slice(0, 10),
        opponent: { ...opponent, crest: opponent.crest ?? undefined },
        isHome,
        result,
        score: score ? `${score.homeTeamGoals} - ${score.awayTeamGoals}` : null,
      }
    }

    if (providerId) {
      const form = await Promise.all(matches.map(async (match): Promise<FormMatch[]> => {
        try {
          const fixtureId = await resolveApiFootballFixtureId({
            localMatchId: match.id, rawData: match.rawData, utcDate: match.utcDate, apiFootballId: match.apiFootballId,
            homeTeamName: match.homeTeam.name, awayTeamName: match.awayTeam.name,
          })
          if (!fixtureId) return []
          const performance = await getFixturePlayerPerformance(fixtureId, providerId, match.homeTeam.name, match.awayTeam.name)
          return performance ? [{ ...matchDetails(match, performance.isHome), ...performance, ratingSource: 'api-football', xG: null, xA: null }] : []
        } catch {
          return []
        }
      }))
      const providerMatches = form.flat().reverse()
      if (providerMatches.length) return formResponse(providerMatches, ['api-football'])
    }

    const form = await Promise.all(matches.map(async (match): Promise<FormMatch[]> => {
      const teamId = match.lineups[0]?.teamId
      if (teamId !== match.homeTeam.id && teamId !== match.awayTeam.id) return []
      const events = (await readStatsBombEvents(match.id)).filter((event) =>
        event.player?.id === id && event.team?.id === teamId && (event.period ?? 1) <= 4,
      )
      if (!events.length) return []
      const shots = events.filter((event) => event.type?.name === 'Shot')
      const xG = shots.every((shot) => typeof shot.shot?.statsbomb_xg === 'number')
        ? Number(shots.reduce((sum, shot) => sum + (shot.shot?.statsbomb_xg ?? 0), 0).toFixed(2)) : null
      return [{
        ...matchDetails(match, teamId === match.homeTeam.id),
        minutes: null, rating: null,
        goals: shots.filter((event) => event.shot?.outcome?.name === 'Goal').length,
        assists: events.filter((event) => event.pass?.goal_assist).length,
        xG, xA: null,
        keyPasses: events.filter((event) => event.pass?.shot_assist || event.pass?.goal_assist).length,
        tackles: events.filter((event) => event.type?.name === 'Duel' && event.duel?.type?.name === 'Tackle').length,
      }]
    }))
    const eventMatches = form.flat().reverse()
    return formResponse(eventMatches, eventMatches.length ? ['statsbomb-open-data'] : [])
  } catch {
    logServerError('player_form_failed', { status: 500 })
    return NextResponse.json({ error: 'form data unavailable' }, { status: 503 })
  }
}
