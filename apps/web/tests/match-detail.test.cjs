jest.mock('next/cache', () => ({ unstable_cache: (handler) => handler }))
jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/env', () => ({ env: {
  FOOTBALL_DATA_API_URL: 'https://football.example/v4', FOOTBALL_DATA_API_KEY: 'token',
  API_FOOTBALL_API_URL: 'https://fixtures.example', API_FOOTBALL_API_KEY: 'token',
} }))
jest.mock('@/lib/provider-timing', () => ({ fetchProvider: jest.fn(), timePredictionFit: (run) => run() }))
jest.mock('@app/database/src/client', () => ({
  __esModule: true,
  default: {
    match: { findUnique: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
    matchEvent: { findMany: jest.fn().mockResolvedValue([]) },
    playerTeam: { findMany: jest.fn() },
    playerPitchPoint: { findMany: jest.fn() },
    $queryRaw: jest.fn(),
  },
}))

const prisma = require('@app/database/src/client').default
const { fetchProvider } = require('@/lib/provider-timing')
const { getMatchDetail } = require('@/services/match.service')
const { toMatchResponse } = require('@/lib/db-helpers')
const { loadHomeReview } = require('@/services/home-review.service')
const { getPlayerSeasonMetricsForTeam } = require('@/lib/api-football')
const { getHistoricalPremierLeagueMatches } = require('@/lib/football-data-uk')
const { applyLiveSubstitutions, matchEvents } = require('@/lib/match-detail')
const providerEvents = require('@/app/api/matches/[id]/provider-events/route')
const { getLineupPlayerProfile } = require('@/lib/lineup-profiles')
const statsRoute = require('@/app/api/matches/[id]/stats/route')
const shotsRoute = require('@/app/api/matches/[id]/shots/route')
const { MATCH_COVERAGE_KEY, fixtureFingerprint, matchCoverageCounts, matchFixture, selectVerifiedShots } = require('@app/database/src/match-coverage')
const { statsBombCoverage } = require('@/lib/statsbomb-match-coverage')
const { highlightlyCoverage } = require('@app/database/src/highlightly-match-details')
const { apiFootballCoverage } = require('@app/database/src/api-football-match-details')
const { matchesPitchFixture, pitchApiEvents, pitchApiLineups } = require('@app/database/src/pitch-api-match-details')
const { normalizePitchNetworks, normalizePitchShots, enrichBookingPlayers } = require('@app/database/src/pitch-api-analytics')
const { enrichSoccerdataApiBookings } = require('@app/database/src/soccerdataapi-bookings')

const homeTeam = { id: 1, name: 'Manchester United FC' }
const awayTeam = { id: 2, name: 'Brentford FC' }
const utcDate = new Date('2024-10-19T14:00:00Z')
const match = {
  id: 42, status: 'TIMED', utcDate, matchday: 8, homeTeamId: 1, awayTeamId: 2,
  homeTeam, awayTeam, score: null, league: { id: 2021, name: 'Premier League' },
  winProbHome: null, events: [], lineups: [],
}

test('SoccerDataAPI distinguishes named player bookings from a separately reported card recipient', () => {
  const fixture = { ...match, score: { homeTeamGoals: 1, awayTeamGoals: 0 } }
  const booking = { eventType: 'booking', team: homeTeam, minute: 90, injuryTime: 3, card: 'YELLOW_CARD', player: null }
  const named = { ...booking, injuryTime: 2, player: { id: 10, name: 'Alex Player' } }
  const card = (id, name, minute = '90') => ({ event_type: 'yellow_card', team: 'home', event_minute: minute, player: { id, name } })
  const provider = {
    id: 31, date: '19/10/2024', time: '14:00', status: 'finished',
    teams: { home: { name: 'Manchester United' }, away: { name: 'Brentford' } },
    goals: { home_ft_goals: 1, away_ft_goals: 0 }, events: [card(10, 'A. Player'), card(11, 'C. Coach')],
  }
  const result = enrichSoccerdataApiBookings(fixture, provider, [named, booking])
  expect(result[0]).toBe(named)
  expect(result[1]).toMatchObject({ player: null, minute: 90, injuryTime: 3,
    bookingRecipient: { source: 'soccerdataapi', sourceId: 11, name: 'C. Coach', minute: 90, injuryTime: null } })
  expect(enrichSoccerdataApiBookings(fixture, provider, result)).toEqual(result)
  expect(enrichSoccerdataApiBookings(fixture, { ...provider, events: [...provider.events, card(12, 'D. Other')] }, [named, booking])).toEqual([named, booking])
  expect(enrichSoccerdataApiBookings(fixture, { ...provider, goals: { home_ft_goals: 0, away_ft_goals: 0 } }, [named, booking])).toEqual([named, booking])
  expect(enrichSoccerdataApiBookings(fixture, { ...provider, events: [card(11, 'C. Coach', '87')] }, [booking])).toEqual([booking])
})

test('a separately verified coach booking resolves a provider minute discrepancy only for the matching fixture', () => {
  const fixture = { id: 560659, utcDate: new Date('2026-11-29T14:05:00Z'),
    homeTeam: { id: 397, name: 'Brighton & Hove Albion FC' }, awayTeam: { id: 67, name: 'Newcastle United FC' },
    score: { homeTeamGoals: 0, awayTeamGoals: 1 } }
  const event = { eventType: 'booking', team: fixture.homeTeam, minute: 61, injuryTime: null, card: 'YELLOW_CARD', player: null }
  const provider = { id: 990111, date: '29/11/2026', time: '14:05', status: 'finished',
    teams: { home: { name: 'Brighton & Hove Albion' }, away: { name: 'Newcastle United' } },
    goals: { home_ft_goals: 0, away_ft_goals: 1 }, events: [
      { event_type: 'yellow_card', team: 'home', event_minute: '58', player: { id: 203564, name: 'F. Hurzeler' } },
    ] }
  expect(enrichSoccerdataApiBookings(fixture, provider, [event])[0]).toMatchObject({ player: null, minute: 61,
    bookingRecipient: { name: 'Fabian Hürzeler', minute: 58, evidenceUrl: expect.stringContaining('fotmob.com') } })
  expect(enrichSoccerdataApiBookings({ ...fixture, id: 123 }, provider, [event])).toEqual([event])
})

test('PitchAPI networks retain inferred links when a receiving player has no recorded location', () => {
  const remote = { id: 'm_example', home_team: { id: 't_home', name: 'Manchester United' }, away_team: { id: 't_away', name: 'Brentford' } }
  const passer = { id: 'p_passer', name: 'Passer', shirt_number: 8 }
  const receiver = { id: 'p_receiver', name: 'Receiver', shirt_number: 9 }
  const result = normalizePitchNetworks(match, remote, { match_id: remote.id, networks: [{ team: remote.home_team,
    window: { until_seconds: 230 }, nodes: [{ player: passer, avg_x: 52.5, avg_y: 34, passes: 1, passes_received: 0 },
      { player: receiver, avg_x: null, avg_y: null, passes: 0, passes_received: 1 }], edges: [{ from: passer, to: receiver, passes: 1 }] }] })
  expect(result.get(homeTeam.id)).toMatchObject({ untilSeconds: 230, nodes: [{ id: passer.id, x: 50, y: 50 }, { id: receiver.id, x: null, y: null }], links: [{ source: passer.id, target: receiver.id, count: 1 }] })
})

test('PitchAPI shots exclude own goals verified in the timeline and reject unexplained score gaps', () => {
  const fixture = { ...match, score: { homeTeamGoals: 1, awayTeamGoals: 0 } }
  const remote = { id: 'm_example', home_team: { id: 't_home', name: 'Manchester United' }, away_team: { id: 't_away', name: 'Brentford' } }
  const player = { id: 'p_example', name: 'Player' }
  const payload = { match_id: remote.id, periods: [{ period: 'FirstHalf', shots: [
    { id: 's_own', player, team_id: 't_away', x: 1, y: 34, minute: 20, event_type: 'Goal', is_own_goal: true, expected_goals: 0 },
    { id: 's_normal', player, team_id: 't_home', x: 52.5, y: 34, minute: 25, event_type: 'Miss', expected_goals: 0.05 },
  ] }] }
  expect(normalizePitchShots(fixture, remote, payload, () => 12)).toBeUndefined()
  const result = normalizePitchShots(fixture, remote, payload, () => 12, [{ eventType: 'goal', type: 'OWN', team: homeTeam, minute: 20 }])
  expect(result).toMatchObject({ source: 'pitch-api-shots', ownGoalsExcluded: { home: 1, away: 0 }, values: [{ playerId: 12, x: 50, y: 50, xG: 0.05 }] })
  const original = { ...result, source: 'understat-shots', values: [...result.values, { ...result.values[0], id: 'own', playerId: null }] }
  const withCoverage = { ...fixture, rawData: { [MATCH_COVERAGE_KEY]: { shots: original, pitchApiShots: result, statistics: { source: 'highlightly', values: { shots: { home: 1, away: 0 } } } } } }
  expect(selectVerifiedShots(withCoverage)).toBe(result)
})

test('ambiguous bookings remain unnamed when the provider has two events at the same minute', () => {
  const booking = { eventType: 'booking', team: homeTeam, minute: 42, injuryTime: null, card: 'YELLOW_CARD', player: null }
  const named = { ...booking, player: { id: 'p_player', name: 'Player' } }
  expect(enrichBookingPlayers([booking], [booking, named])).toEqual([booking])
  expect(enrichBookingPlayers([booking], [named])).toMatchObject([{ player: named.player, playerSource: 'pitch-api' }])
})

test('match stats use independently verified shot totals only when they agree with the selected shot map', async () => {
  const fixture = { ...match, status: 'FINISHED', score: { homeTeamGoals: 1, awayTeamGoals: 0 }, statistics: [] }
  const fingerprint = fixtureFingerprint(fixture)
  const shot = { id: 's1', teamId: homeTeam.id, player: 'Player', playerId: 4, minute: 20, outcome: 'Goal', x: 90, y: 50, xG: 0.4 }
  const coverage = { statistics: { source: 'highlightly', values: { shots: { home: 2, away: 0 } } },
    pitchApiShots: { source: 'pitch-api-shots', fingerprint, values: [shot] },
    pitchApiShotTotals: { fingerprint, values: { home: 1, away: 0 } } }
  prisma.match.findUnique.mockResolvedValueOnce({ ...fixture, rawData: { id: fixture.id, [MATCH_COVERAGE_KEY]: coverage } })
    .mockResolvedValueOnce({ ...fixture, rawData: { id: fixture.id, [MATCH_COVERAGE_KEY]: { ...coverage, pitchApiShotTotals: { fingerprint, values: { home: 3, away: 0 } } } } })
  const context = { params: Promise.resolve({ id: String(fixture.id) }) }
  const request = new Request('http://localhost')
  expect(await (await statsRoute.GET(request, context)).json()).toMatchObject({ shots: { home: 1, away: 0 }, shotSource: 'pitch-api', alternativeShotTotals: { source: 'highlightly', home: 2, away: 0 } })
  expect(await (await statsRoute.GET(request, context)).json()).toMatchObject({ shots: { home: 2, away: 0 }, source: 'highlightly' })
})

test('a fixture-specific published shot total retains the differing original provider total', async () => {
  const fixture = { ...match, id: 560562, status: 'FINISHED', utcDate: new Date('2026-09-05T14:00:00Z'),
    homeTeam: { id: 351, name: 'Nottingham Forest FC' }, awayTeam: { id: 73, name: 'Tottenham Hotspur FC' },
    score: { homeTeamGoals: 0, awayTeamGoals: 0 }, statistics: [] }
  const fingerprint = fixtureFingerprint(fixture)
  const shots = [351, 73].flatMap(teamId => Array.from({ length: 12 }, (_, index) => ({ id: `${teamId}-${index}`, teamId, playerId: 1, xG: 0.1 })))
  const coverage = { statistics: { source: 'football-data.co.uk', values: { shots: { home: 12, away: 11 } } },
    pitchApiShots: { source: 'pitch-api-shots', fingerprint, values: shots },
    pitchApiShotTotals: { fingerprint, values: { home: 12, away: 11 } } }
  const rawData = { id: fixture.id, [MATCH_COVERAGE_KEY]: coverage }
  const request = new Request('http://localhost')
  const context = { params: Promise.resolve({ id: String(fixture.id) }) }
  prisma.match.findUnique.mockResolvedValueOnce({ ...fixture, rawData })
    .mockResolvedValueOnce({ ...fixture, rawData, score: { homeTeamGoals: 1, awayTeamGoals: 0 } })
  expect(await (await statsRoute.GET(request, context)).json()).toMatchObject({ shots: { home: 12, away: 12 }, shotSource: 'stats-perform-report',
    shotSourceUrl: expect.stringContaining('soccernews.com'), alternativeShotTotals: { source: 'football-data.co.uk', home: 12, away: 11 } })
  expect(await (await statsRoute.GET(request, context)).json()).toMatchObject({ shots: { home: 12, away: 11 } })
})

test('verified shot coordinates keep provider xG separate and are skipped after a score correction', async () => {
  const fixture = { ...match, status: 'FINISHED', score: { homeTeamGoals: 2, awayTeamGoals: 1 } }
  const shot = { id: '18', teamId: homeTeam.id, player: 'Attacker', playerId: 4, minute: 18,
    x: 92, y: 36, outcome: 'SavedShot', xG: 0 }
  const rawData = { id: match.id, [MATCH_COVERAGE_KEY]: {
    shots: { source: 'understat-shots', fingerprint: fixtureFingerprint(fixture), values: [shot] },
  } }
  prisma.match.findUnique.mockResolvedValueOnce({ ...fixture, rawData })
    .mockResolvedValueOnce({ ...fixture, rawData, score: { homeTeamGoals: 2, awayTeamGoals: 2 } })
  const context = { params: Promise.resolve({ id: String(match.id) }) }
  const stored = await shotsRoute.GET(new Request('http://localhost'), context)
  expect(await stored.json()).toMatchObject({
    available: true, source: 'understat-shots', xgModel: null,
    shots: [{ x: 92, y: 36, xG: null, providerXg: 0, isGoal: false }],
  })
  const corrected = await shotsRoute.GET(new Request('http://localhost'), context)
  expect(await corrected.json()).toMatchObject({ available: false, shots: [] })
})

test('Home review uses the latest match with a complete verified statistic and preserves real zeroes', async () => {
  const score = { homeTeamGoals: 0, awayTeamGoals: 2 }
  prisma.match.findMany.mockResolvedValueOnce([
    { ...match, id: 44, score, rawData: { statistics: { shots: { home: 18, away: 9 } } } },
    {
      ...match, id: 43, score,
      rawData: { [MATCH_COVERAGE_KEY]: { statistics: {
        source: 'highlightly',
        values: { shotsOnTarget: { home: 0, away: 5 }, possession: { home: 45, away: null } },
      } } },
    },
  ])

  const review = await loadHomeReview()
  expect(review).toMatchObject({
    id: 43, score, source: 'highlightly', stats: [{ key: 'shotsOnTarget', home: 0, away: 5 }],
  })
  expect(review).not.toHaveProperty('rawData')
  expect(prisma.match.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
    where: expect.objectContaining({ status: 'FINISHED', score: { isNot: null } }),
  }))
})

test('match details use the score, lineup and goals written by the sync', async () => {
  prisma.match.findUnique.mockResolvedValueOnce({
    ...match, status: 'FINISHED',
    score: { homeTeamGoals: 2, awayTeamGoals: 1, homeTeamGoalsHT: 0, awayTeamGoalsHT: 1 },
    events: [{ team: 'AWAY', type: 'GOAL', minute: 27, player: { id: 12, name: 'Scorer' } }],
    lineups: [{ teamId: 1, playerId: 16, isStarter: true, player: { id: 16, name: 'Starter' } }],
  })
  prisma.match.findMany.mockResolvedValueOnce([{
    id: 41, utcDate: new Date('2024-10-06T13:00:00Z'),
    homeTeam: { id: 3, name: 'Opponent' }, awayTeam: homeTeam, score: { homeTeamGoals: 2, awayTeamGoals: 0 },
  }]).mockResolvedValueOnce([])
  const score = { fullTime: { home: 2, away: 1 }, halfTime: { home: 0, away: 1 } }

  const detail = await getMatchDetail(42)
  expect(detail).toMatchObject({
    cache: 'finished',
    data: {
      status: 'FINISHED', score, prediction: null,
      homeTeam: { lineup: [{ id: 16, name: 'Starter' }] },
      goals: [{ minute: 27, scorer: { name: 'Scorer' } }],
      recentForm: { home: [{ id: 41, scored: 0, conceded: 2 }], away: [] },
    },
  })
  expect(fetchProvider).not.toHaveBeenCalled()
  expect(prisma.match.findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
    where: expect.objectContaining({ id: { not: 42 }, utcDate: { lt: utcDate }, status: 'FINISHED' }),
    take: 5,
  }))
})

test('opening a past scheduled match with no synced result makes no provider requests', async () => {
  prisma.match.findUnique.mockResolvedValueOnce(match)
  prisma.match.findMany.mockResolvedValue([])

  const detail = await getMatchDetail(42)
  expect(detail.data).toMatchObject({
    status: 'TIMED', score: { fullTime: { home: null, away: null } }, prediction: null,
  })
  expect(fetchProvider).not.toHaveBeenCalled()
})

test('concurrent Premier League match pages share one history load and fit', async () => {
  const upcoming = { ...match, leagueId: match.league.id, seasonId: null, utcDate: new Date(Date.now() + 86_400_000) }
  prisma.match.findUnique.mockResolvedValueOnce(upcoming)
    .mockResolvedValueOnce({
      ...upcoming, id: 43, homeTeam: awayTeam, awayTeam: homeTeam,
    })
  prisma.match.findMany.mockClear()
  prisma.match.findMany.mockResolvedValue([])
  const matches = await Promise.all([getMatchDetail(42), getMatchDetail(43)])
  const historyLoads = prisma.match.findMany.mock.calls.filter(([query]) => query.where.leagueId === 2021)
  expect(historyLoads).toHaveLength(1)
  expect(historyLoads[0][0].where.utcDate.lt.toISOString()).toMatch(/T00:00:00\.000Z$/)
  expect(matches.every(({ data }) => data.prediction?.homeWin > 0)).toBe(true)
})

test('fixtures outside Premier League never produce a match detail or prediction', async () => {
  const fixture = {
    ...match, league: { id: 2014, name: 'La Liga' }, leagueId: 2014, seasonId: 8,
    utcDate: new Date(Date.now() + 86_400_000), winProbHome: 99, winProbDraw: 1, winProbAway: 0,
  }
  prisma.match.findUnique.mockResolvedValueOnce(fixture)
  prisma.match.findMany.mockClear()
  expect((await getMatchDetail(fixture.id)).status).toBe(404)
  expect(toMatchResponse(fixture).prediction).toBeNull()
  expect(prisma.match.findMany).not.toHaveBeenCalled()
})

test('identical provider lookups share in-flight requests and retry after failure', async () => {
  fetchProvider.mockClear()
  fetchProvider.mockRejectedValueOnce(new Error('provider timed out'))
  const lookup = () => getPlayerSeasonMetricsForTeam('Alex Example', 'Arsenal FC', 2026, 39)
  const failed = await Promise.allSettled([lookup(), lookup()])
  expect(failed.map(({ status }) => status)).toEqual(['rejected', 'rejected'])
  expect(fetchProvider).toHaveBeenCalledTimes(1)

  fetchProvider.mockResolvedValueOnce(Response.json({ response: [{ team: { id: 42, name: 'Arsenal' } }] }))
  fetchProvider.mockResolvedValueOnce(Response.json({ response: [{ team: { id: 42 }, players: [{ id: 1, name: 'Alex Example' }] }] }))
  fetchProvider.mockResolvedValueOnce(Response.json({ response: [{ player: { id: 1 }, statistics: [
    { team: { id: 42 }, league: { id: 39 }, games: { appearences: 6, minutes: 500 }, goals: { total: 2 } },
  ] }] }))
  const successful = await Promise.all([lookup(), lookup()])
  expect(successful).toEqual([expect.objectContaining({ matchesPlayed: 6 }), expect.objectContaining({ matchesPlayed: 6 })])
  expect(fetchProvider).toHaveBeenCalledTimes(4)
})

test('historical match stats keep reported zero values and leave missing columns empty', async () => {
  const csv = 'Date,HomeTeam,AwayTeam,FTHG,FTAG,HS,AS,HST,AST,HC,AC\n19/10/2024,Man United,Brentford,2,1,12,5,8,0,7,\n'
  fetchProvider.mockResolvedValueOnce(new Response(csv))
  const [result] = await getHistoricalPremierLeagueMatches(2024, [
    { ...homeTeam, shortName: 'Man United', crest: null },
    { ...awayTeam, shortName: 'Brentford', crest: null },
  ])
  expect(result).toMatchObject({
    homeTeam: { id: 1 }, awayTeam: { id: 2 },
    statistics: { shots: { home: 12, away: 5 }, shotsOnTarget: { home: 8, away: 0 }, corners: { home: 7, away: null } },
  })
})

test.each([
  ['19/10/2024,Man United,Brentford,2,1,12,5,8,0', true],
  ['19/10/2024,Man United,Brentford,1,1,12,5,8,0', false],
  ['19/10/2024,Man United,Brentford,2,1,12,5,8,0\n19/10/2024,Man United,Brentford,2,1,14,7,9,0', false],
])('stats fallback uses a unique verified archive match for %s', async (results, available) => {
  prisma.match.findUnique.mockResolvedValueOnce({
    ...match, status: 'FINISHED', rawData: { id: 42 }, statistics: [],
    season: { year: 2024, isCurrent: true }, score: { homeTeamGoals: 2, awayTeamGoals: 1 },
  })
  fetchProvider.mockResolvedValueOnce(new Response('Date,HomeTeam,AwayTeam,FTHG,FTAG,HS,AS,HST,AST\n' + results))
  const response = await statsRoute.GET(new Request('https://local.example'), { params: Promise.resolve({ id: '42' }) })
  expect(await response.json()).toMatchObject({
    available, source: available ? 'football-data.co.uk' : 'unavailable',
    shotsOnTarget: available ? { home: 8, away: 0 } : { home: null, away: null },
  })
  expect(fetchProvider).toHaveBeenCalledWith(
    expect.stringContaining('/2425/E0.csv'), expect.objectContaining({ next: { revalidate: 3600 } }),
  )
})

test('historical fixtures use official club crests when imported teams share the same name', async () => {
  fetchProvider.mockResolvedValueOnce(new Response('Date,HomeTeam,AwayTeam,FTHG,FTAG\n30/08/2025,Arsenal,Burnley,1,0\n'))
    .mockResolvedValueOnce(Response.json({
      teams: [{ id: 328, name: 'Burnley FC', shortName: 'Burnley', crest: 'https://crests.football-data.org/328.png' }],
    }))
  const [result] = await getHistoricalPremierLeagueMatches(2025, [
    { id: 1, name: 'Arsenal', shortName: 'Arsenal', crest: null },
    { id: 57, name: 'Arsenal FC', shortName: 'Arsenal', crest: 'https://crests.football-data.org/57.png' },
  ])
  expect(result).toMatchObject({
    homeTeam: { id: 57, crest: 'https://crests.football-data.org/57.png' },
    awayTeam: { id: 328, crest: 'https://crests.football-data.org/328.png' },
  })
})

test('the event feed deduplicates reported goals and retains simultaneous substitutions', () => {
  const scorer = { id: 12, name: 'Scorer' }
  const goal = { minute: 12, team: awayTeam, scorer }
  const substitutes = [
    { minute: 68, team: homeTeam, playerOut: { id: 2, name: 'One' }, playerIn: { id: 3, name: 'Three' } },
    { minute: 68, team: homeTeam, playerOut: { id: 4, name: 'Four' }, playerIn: { id: 5, name: 'Five' } },
  ]
  const events = matchEvents({ goals: [goal], substitutions: substitutes }, [
    { ...goal, eventType: 'goal', scorer: { ...scorer, id: 92 } },
    { ...goal, eventType: 'goal', minute: 55, analyticsSource: 'GENERATED' },
  ])

  expect(events.map(({ eventType }) => eventType)).toEqual(['goal', 'sub', 'sub'])
  const teamWithoutLineup = { id: homeTeam.id }
  expect(applyLiveSubstitutions(teamWithoutLineup, events)).toBe(teamWithoutLineup)
  const team = { ...homeTeam, lineup: substitutes.map(({ playerOut }) => playerOut) }
  expect(applyLiveSubstitutions(team, events).lineup.map(({ id }) => id)).toEqual([3, 5])
})

test('supplemental details are served from the API-Football data persisted by the importer', async () => {
  const player = { id: 35, name: 'A Player' }
  const team = { id: 44, name: 'Manchester Utd' }
  const saved = apiFootballCoverage(match, {
    teams: { home: team, away: { id: 45, name: 'Brentford' } },
    events: [
      { type: 'Goal', detail: 'Normal Goal', time: { elapsed: 44, extra: 2 }, player, team },
      { type: 'Goal', detail: 'Missed Penalty', time: { elapsed: 55 }, player, team },
    ],
    lineups: [{ team, formation: '4-3-3', startXI: [
      { player: { ...player, number: 8 } },
      { player: { id: 9, name: 'Unlinked Player' } },
    ] }],
  })
  prisma.match.findUnique.mockResolvedValueOnce({ ...match, rawData: { id: 42, [MATCH_COVERAGE_KEY]: saved } })
  prisma.playerTeam.findMany.mockResolvedValueOnce([
    { teamId: 1, player: { id: 125, name: 'Alex Player', apiFootballId: 35 } },
    { teamId: 1, player: { id: 35, name: 'Adam Player', apiFootballId: 80 } },
    { teamId: 2, player: { id: 99, name: 'Unlinked Player' } },
  ])

  const response = await providerEvents.GET(new Request('https://local.example'), { params: Promise.resolve({ id: '42' }) })
  expect(await response.json()).toMatchObject({
    available: true, source: 'api-football',
    events: [{ eventType: 'goal', minute: 44, injuryTime: 2, team: homeTeam }],
    lineups: [{ teamId: homeTeam.id, formation: '4-3-3', players: [
      { ...player, shirtNumber: 8, profileId: 125 },
      { id: 9, profileId: 'lineup-42-1-9' },
    ] }],
  })
  const storedFixture = { ...match, rawData: { id: 42, [MATCH_COVERAGE_KEY]: saved } }
  prisma.match.findUnique.mockResolvedValueOnce(storedFixture).mockResolvedValueOnce(storedFixture)
  expect(await getLineupPlayerProfile('lineup-42-1-9')).toMatchObject({
    name: 'Unlinked Player', lineupMatchId: 42, teams: [homeTeam],
  })
  expect(await getLineupPlayerProfile('lineup-42-2-9')).toBeNull()
  expect(fetchProvider).not.toHaveBeenCalled()
})

test('missing saved details for a finished current-season fixture do not call a provider', async () => {
  const fixture = { ...match, status: 'FINISHED', rawData: { id: 42 }, statistics: [] }
  prisma.match.findUnique.mockResolvedValueOnce(fixture).mockResolvedValueOnce(fixture)
  const request = new Request('https://local.example/matches/42')
  const params = { params: Promise.resolve({ id: '42' }) }

  expect(await (await providerEvents.GET(request, params)).json()).toMatchObject({
    available: false, events: [], lineups: [],
  })
  expect(await (await statsRoute.GET(request, params)).json()).toMatchObject({
    available: false, source: 'unavailable', momentum: [], momentumProvenance: 'unavailable',
  })
  expect(fetchProvider).not.toHaveBeenCalled()
})

test('finished match momentum uses verified timeline goals and cards when the event table has no usable events', async () => {
  prisma.match.findUnique.mockResolvedValueOnce({
    ...match, status: 'FINISHED', statistics: [],
    events: [
      { minute: 4, type: 'SHOT', team: 'HOME', analyticsSource: null },
      { minute: 6, type: 'GOAL', team: 'HOME', analyticsSource: 'GENERATED' },
      { minute: 68, type: 'SUBSTITUTION', team: 'HOME', analyticsSource: 'REAL' },
    ],
    rawData: { id: 42, [MATCH_COVERAGE_KEY]: { events: { source: 'highlightly', values: [
      { eventType: 'sub', minute: 8, team: awayTeam },
      { eventType: 'booking', minute: 13, team: homeTeam, card: 'RED_CARD' },
      { eventType: 'goal', minute: 3, team: { id: 3 } },
      { eventType: 'goal', minute: 52, team: awayTeam, type: 'OWN' },
      { eventType: 'goal', minute: 27, team: homeTeam, type: 'PENALTY' },
    ] } } },
  })
  const response = await statsRoute.GET(new Request('https://local.example'), { params: Promise.resolve({ id: '42' }) })
  const data = await response.json()
  expect(data.momentumProvenance).toBe('real')
  expect(data.momentum).toEqual(expect.arrayContaining([
    { minute: 5, value: 0 }, { minute: 10, value: 0 }, { minute: 15, value: -60 },
    { minute: 30, value: 100 }, { minute: 55, value: -100 },
  ]))
  expect(data.momentum.at(-1).minute).toBe(90)
  expect(fetchProvider).not.toHaveBeenCalled()
})

test('momentum preserves usable match events without counting the imported timeline again', async () => {
  prisma.match.findUnique.mockResolvedValueOnce({
    ...match, status: 'FINISHED', statistics: [],
    events: [{ minute: 18, team: 'HOME', type: 'YELLOW_CARD', analyticsSource: 'REAL' }],
    rawData: { id: 42, [MATCH_COVERAGE_KEY]: { events: { source: 'api-football', values: [
      { eventType: 'booking', minute: 18, team: homeTeam, card: 'YELLOW_CARD' },
    ] } } },
  })
  const response = await statsRoute.GET(new Request('https://local.example'), { params: Promise.resolve({ id: '42' }) })
  const data = await response.json()
  expect(data.momentumProvenance).toBe('real')
  expect(data.momentum).toContainEqual({ minute: 20, value: -15 })
})

test('provider links expire when fixture identity changes and completeness requires distinct teams and players', () => {
  const players = Array.from({ length: 11 }, (_, id) => ({ id: id + 1, name: 'Player' }))
  const home = { teamId: homeTeam.id, players }
  const away = { teamId: awayTeam.id, players }
  expect(fixtureFingerprint(match)).not.toBe(fixtureFingerprint({ ...match, score: { homeTeamGoals: 1, awayTeamGoals: 0 } }))
  expect(matchCoverageCounts({ lineups: { values: [home, away] } }).lineups).toBe(true)
  expect(matchCoverageCounts({ lineups: { values: [home, home] } }).lineups).toBe(false)
  expect(matchCoverageCounts({ lineups: { values: [home, { ...away, players: Array(11).fill(players[0]) }] } }).lineups).toBe(false)
})

test('PitchAPI verifies the fixture and final goal count, including own goals and substitutions', () => {
  const fixture = { ...match, score: { homeTeamGoals: 1, awayTeamGoals: 0 } }
  const provider = { id: 'm_test', time_utc: utcDate.toISOString(), score_home: 1, score_away: 0,
    home_team: { id: 't_home', name: 'Manchester United' }, away_team: { id: 't_away', name: 'Brentford' } }
  const goal = { event_type: 'goal', team_id: 't_home', minute: 45, minute_added: 2,
    player: { id: 'p_own', name: 'Away Player' }, is_own_goal: true }
  const sub = { event_type: 'substitution', team_id: 't_away', minute: 60,
    player: { id: 'p_out', name: 'Player Out' }, sub_in_player: { id: 'p_in', name: 'Player In' } }
  const unnamedCard = { event_type: 'yellowcard', team_id: 't_home', minute: 80, player: { id: 'p_staff', name: '' } }
  expect(matchesPitchFixture(fixture, provider)).toBe(true)
  expect(matchesPitchFixture(fixture, { ...provider, score_home: 2 })).toBe(false)
  expect(pitchApiEvents(fixture, provider, { match_id: provider.id, events: [goal, sub, unnamedCard] })).toMatchObject({ events: {
    source: 'pitch-api', values: [
      { eventType: 'goal', team: homeTeam, injuryTime: 2, scorer: goal.player, type: 'OWN' },
      { eventType: 'sub', team: awayTeam, playerOut: sub.player, playerIn: sub.sub_in_player },
      { eventType: 'booking', team: homeTeam, minute: 80, player: null, card: 'YELLOW_CARD' },
    ],
  } })
  expect(pitchApiEvents(fixture, provider, { match_id: provider.id, events: [sub] })).toEqual({})
  expect(pitchApiEvents(fixture, provider, { match_id: 'm_other', events: [goal] })).toEqual({})
})

test('PitchAPI lineups require confirmed, unique starting XIs for both verified teams', () => {
  const provider = { id: 'm_test', home_team: { id: 't_home' }, away_team: { id: 't_away' } }
  const starters = prefix => Array.from({ length: 11 }, (_, i) => ({ player_id: `p_${prefix}${i}`, name: `Player ${i}`, shirt_number: String(i + 1) }))
  const home = { confirmed: true, formation: '4-3-3', starters: starters('h'), subs: [{ player_id: 'p_sub', name: 'Sub' }] }
  const away = { confirmed: true, formation: '4-4-2', starters: starters('a') }
  const data = { match_id: provider.id, home_team: provider.home_team, away_team: provider.away_team, home, away }
  const result = pitchApiLineups(match, provider, data)
  expect(matchCoverageCounts(result).lineups).toBe(true)
  expect(result.lineups.values[0]).toMatchObject({ teamId: homeTeam.id, formation: '4-3-3',
    players: expect.arrayContaining([{ id: 'p_h0', name: 'Player 0', shirtNumber: 1 }]), bench: [{ id: 'p_sub', name: 'Sub', shirtNumber: null }] })
  expect(pitchApiLineups(match, provider, { ...data, away: { ...away, confirmed: false } })).toEqual({})
  expect(pitchApiLineups(match, provider, { ...data, home: { ...home, starters: Array(11).fill(home.starters[0]) } })).toEqual({})
  expect(pitchApiLineups(match, provider, { ...data, home_team: provider.away_team })).toEqual({})
})

test('PitchAPI lineup profiles use verified player links and preserve unmatched provider IDs', async () => {
  const fixture = { ...match, status: 'FINISHED', score: { homeTeamGoals: 1, awayTeamGoals: 0 } }
  const players = [{ id: 'p_known', name: 'Provider Alias' }, { id: 'p_unknown', name: 'Academy Player' }]
  const saved = { lineups: { source: 'pitch-api', values: [{ teamId: homeTeam.id, players }] },
    pitchApiHeatmap: { fingerprint: fixtureFingerprint(fixture), matchId: 'm_test', matchedPlayers: 1 } }
  const stored = { ...fixture, rawData: { id: match.id, [MATCH_COVERAGE_KEY]: saved } }
  prisma.match.findUnique.mockResolvedValueOnce(stored).mockResolvedValueOnce(stored)
  prisma.playerTeam.findMany.mockResolvedValueOnce([])
  prisma.playerPitchPoint.findMany.mockResolvedValueOnce([{ externalId: 'm_test:p_known:0:0', playerId: 125 }])
  const response = await providerEvents.GET(new Request('https://local.example'), { params: Promise.resolve({ id: '42' }) })
  expect(await response.json()).toMatchObject({ lineupSource: 'pitch-api', lineups: [{ players: [
    { id: 'p_known', profileId: 125 }, { id: 'p_unknown', profileId: 'lineup-42-1-p_unknown' },
  ] }] })
  expect(await getLineupPlayerProfile('lineup-42-1-p_unknown')).toMatchObject({ name: 'Academy Player', lineupMatchId: 42, teams: [homeTeam] })
})

test('saved statistics serve from the database even for a league with an internal ID', async () => {
  prisma.match.findUnique.mockResolvedValueOnce({
    ...match, status: 'FINISHED', league: { id: 2, name: 'Premier League' },
    events: [], statistics: [],
    rawData: { [MATCH_COVERAGE_KEY]: {
      statistics: { source: 'football-data.co.uk', values: { shots: { home: 10, away: 0 } } },
    } },
  })
  const response = await statsRoute.GET(new Request('https://local.example'), { params: Promise.resolve({ id: '42' }) })
  expect(await response.json()).toMatchObject({
    available: true, source: 'football-data.co.uk', shots: { home: 10, away: 0 },
  })
  expect(fetchProvider).not.toHaveBeenCalled()
})

test('archive matching uses portable club names but requires the same score and home-away sides', () => {
  const fixture = { ...match, homeTeam: { id: 3, name: 'Coventry City FC' },
    score: { homeTeamGoals: 2, awayTeamGoals: 1 } }
  const found = { date: utcDate.toISOString(), home: 'Coventry', away: 'Brentford', score: { home: 2, away: 1 } }
  expect(matchFixture(fixture, found, false)).toBe(true)
  expect(matchFixture(fixture, { ...found, score: { home: 1, away: 2 } }, false)).toBe(false)
  expect(matchFixture(fixture, { ...found, home: 'Brentford', away: 'Coventry' }, false)).toBe(false)
})

test('historical event summaries exclude shootouts and reject colliding provider team IDs', () => {
  const shooter = { id: 19, name: 'Finisher' }
  const recorded = [
    { team: homeTeam, type: { name: 'Starting XI' }, tactics: { lineup: [{ player: shooter }] } },
    { team: awayTeam, type: { name: 'Starting XI' } },
    { team: homeTeam, type: { name: 'Shot' }, shot: { outcome: { name: 'Goal' } }, player: shooter, minute: 15, period: 1 },
    { team: awayTeam, type: { name: 'Shot' }, shot: { outcome: { name: 'Goal' } }, minute: 120, period: 5 },
    { team: awayTeam, type: { name: 'Half End' }, period: 2 },
  ]
  expect(statsBombCoverage(match, recorded)).toMatchObject({
    statistics: { source: 'statsbomb-open-data', values: { shots: { home: 1, away: 0 } } },
    events: { values: [{ eventType: 'goal', scorer: shooter, minute: 15 }] },
  })
  expect(statsBombCoverage({ ...match, homeTeam: { ...homeTeam, name: 'Unrelated FC' } }, recorded)).toEqual({})
})

test('sums the three reported shot categories when Highlightly omits total shots', () => {
  const provider = {
    homeTeam, awayTeam,
    statistics: [
      { team: homeTeam, statistics: [
        { displayName: 'Shots on target', value: 7 },
        { displayName: 'Shots off target', value: 1 },
        { displayName: 'Blocked shots', value: 2 },
      ] },
      { team: awayTeam, statistics: [{ displayName: 'Shots on target', value: 0 }] },
    ],
  }
  expect(highlightlyCoverage(match, provider).statistics.values).toMatchObject({
    shots: { home: 10, away: null },
    shotsOnTarget: { home: 7, away: 0 },
  })
})

test('Highlightly keeps the named bench separate and preserves reported zero cards', () => {
  const detail = { homeTeam, awayTeam, statistics: [
    { team: homeTeam, statistics: [{ displayName: 'Red Cards', value: 0 }] },
  ] }
  const coverage = highlightlyCoverage(match, detail, { homeTeam: {
    ...homeTeam, initialLineup: [[{ id: 91, name: 'Starter', number: 1 }]],
    substitutes: [{ name: 'Reserve', number: 12 }, { name: '\u0020' }],
  } })
  expect(coverage.statistics.values.redCards).toEqual({ home: 0, away: null })
  expect(coverage.lineups.values).toMatchObject([{
    players: [{ id: 91, name: 'Starter' }], bench: [{ name: 'Reserve', shirtNumber: 12 }],
  }])
})

test('fixture prediction uses complete discipline records in the season sample', async () => {
  const fixture = { ...match, leagueId: 2, league: { id: 2, name: 'Premier League' }, seasonId: 5,
    utcDate: new Date(Date.now() + 86_400_000) }
  const results = Array.from({ length: 10 }, (_, index) => ({
    homeTeamId: 1, awayTeamId: 2, score: { homeTeamGoals: 2, awayTeamGoals: 1 },
    rawData: { [MATCH_COVERAGE_KEY]: { discipline: { source: 'football-data.co.uk', values: {
      yellowCards: { home: 2, away: 3 }, redCards: { home: 0, away: index === 0 ? null : 0 },
    } } } },
  }))
  prisma.match.findUnique.mockResolvedValueOnce(fixture)
  prisma.match.findMany.mockResolvedValue([])
  prisma.$queryRaw.mockResolvedValueOnce(results)
  try {
    const prediction = await getMatchDetail(fixture.id)
    expect(prediction.cache).toBe('upcoming')
    expect(prediction.data.predictionInputs).toMatchObject({
      expectedGoals: { home: expect.any(Number), away: expect.any(Number) }, source: 'premier-league-history',
      cards: { yellowCards: { average: 5, matches: 10, sources: ['football-data.co.uk'] } },
    })
    expect(prediction.data.predictionInputs.cards.redCards).toBeUndefined()
  } finally {
    prisma.match.findMany.mockReset()
    prisma.$queryRaw.mockReset()
  }
})
