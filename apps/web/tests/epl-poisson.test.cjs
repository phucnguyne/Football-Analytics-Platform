jest.mock('@/lib/request-budget', () => ({ reserveProviderRequest: async () => true }))
jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/env', () => ({ env: { FOOTBALL_DATA_API_URL: 'https://example.test' } }))
jest.mock('@/services/standings.service', () => ({ getCompetitionStandings: jest.fn().mockResolvedValue(null) }))

const { computeMatchProbabilities } = require('@/lib/poisson')
const { fitPremierLeaguePoisson } = require('@/lib/epl-poisson')
const { getSeasonPrediction } = require('@/services/season-prediction.service')
const { getCompetitionStandings } = require('@/services/standings.service')

test('Premier League model fits the bundled results and excludes same-day and future scores', () => {
  const now = new Date('2026-11-26T14:00:00Z')
  const archive = fitPremierLeaguePoisson([], now)
  const fitted = fitPremierLeaguePoisson([
    { date: '2026-11-25', home: 'Arsenal', away: 'Aston Villa', homeGoals: 3, awayGoals: 0 },
    { date: '2026-11-26', home: 'Arsenal', away: 'Chelsea', homeGoals: 8, awayGoals: 0 },
    { date: '2026-11-27', home: 'Arsenal', away: 'Chelsea', homeGoals: 8, awayGoals: 0 },
  ], now)
  expect(archive.historyMatches).toBe(3040)
  expect(fitted.historyMatches).toBe(3041)
  const { home, away } = fitted.expectedGoals('Arsenal FC', 'Chelsea FC')
  expect(home).toBeGreaterThan(0)
  expect(away).toBeGreaterThan(0)
  const probabilities = computeMatchProbabilities(home, away, 15)
  expect(Math.abs(probabilities.homeWin + probabilities.draw + probabilities.awayWin - 100)).toBeLessThan(0.2)
})

test('the provider result replaces the matching historical fixture for fitting', () => {
  const now = new Date('2026-11-26')
  const model = fitPremierLeaguePoisson([
    { date: '2025-08-15', home: 'Liverpool', away: 'Bournemouth', homeGoals: 4, awayGoals: 2 },
  ], now)
  expect(model.historyMatches).toBe(3040)
})

test('season simulations use the same historical model and keep recorded points', async () => {
  jest.useFakeTimers({ now: new Date('2026-11-26T14:00:00Z') })
  const random = jest.spyOn(Math, 'random').mockReturnValue(0)
  const arsenal = { id: 57, name: 'Arsenal FC' }
  const chelsea = { id: 61, name: 'Chelsea FC' }
  const provider = jest.spyOn(global, 'fetch')
    .mockResolvedValueOnce(Response.json({ name: 'Premier League', currentSeason: { startDate: '2026-08-21' } }))
    .mockResolvedValueOnce(Response.json({ matches: [
      { utcDate: '2026-10-01T19:00Z', status: 'FINISHED', homeTeam: arsenal, awayTeam: chelsea,
        score: { fullTime: { home: 2, away: 1 } } },
      { utcDate: '2026-12-01T19:00Z', status: 'TIMED', homeTeam: chelsea, awayTeam: arsenal },
      { utcDate: '2026-11-24T19:00Z', status: 'TIMED', homeTeam: arsenal, awayTeam: chelsea },
      { utcDate: '2026-11-20T19:00Z', status: 'POSTPONED', homeTeam: chelsea, awayTeam: arsenal },
      { utcDate: '2026-12-10T19:00Z', status: 'SCHEDULED', homeTeam: arsenal, awayTeam: chelsea },
      { utcDate: '2026-11-21T19:00Z', status: 'CANCELLED', homeTeam: chelsea, awayTeam: arsenal },
    ] }))
  try {
    const result = await getSeasonPrediction()
    expect(result.data).toMatchObject({
      season: 2026, matchesPlayed: 1, matchesRemaining: 4,
      formHalfLifeDays: 365, strengthPriorMatches: 6,
      teams: [
        { name: 'Arsenal FC', currentPlayed: 1, currentPoints: 3, avgPoints: 7 },
        { name: 'Chelsea FC', currentPlayed: 1, currentPoints: 0, avgPoints: 4 },
      ],
    })
    expect(result.data.source).toContain('OpenFootball')
  } finally {
    random.mockRestore()
    provider.mockRestore()
    jest.useRealTimers()
  }
})

test('season simulations keep live fixtures until their final score counts once', async () => {
  jest.useFakeTimers({ now: new Date('2026-11-26T14:00:00Z') })
  const random = jest.spyOn(Math, 'random').mockReturnValue(0)
  const provider = jest.spyOn(global, 'fetch')
  const arsenal = { id: 57, name: 'Arsenal FC' }
  const chelsea = { id: 61, name: 'Chelsea FC' }
  const everton = { id: 62, name: 'Everton FC' }
  const liverpool = { id: 64, name: 'Liverpool FC' }

  async function forecast(status, score) {
    provider
      .mockResolvedValueOnce(Response.json({ name: 'Premier League', currentSeason: { startDate: '2026-08-21' } }))
      .mockResolvedValueOnce(Response.json({ matches: [
        { utcDate: '2026-10-01T19:00Z', status: 'FINISHED', homeTeam: arsenal, awayTeam: chelsea,
          score: { fullTime: { home: 2, away: 1 } } },
        { utcDate: '2026-11-26T13:00Z', status, homeTeam: chelsea, awayTeam: arsenal, score },
        { utcDate: '2026-11-26T13:00Z', status: 'PAUSED', homeTeam: everton, awayTeam: liverpool,
          score: { fullTime: { home: 4, away: 0 } } },
        { utcDate: '2026-12-01T19:00Z', status: 'TIMED', homeTeam: arsenal, awayTeam: chelsea },
      ] }))
    return (await getSeasonPrediction()).data
  }

  try {
    const beforeKickoff = await forecast('TIMED')
    expect(beforeKickoff).toMatchObject({
      matchesPlayed: 1, matchesRemaining: 3,
      teams: expect.arrayContaining([
        expect.objectContaining({ name: 'Arsenal FC', currentPlayed: 1, currentPoints: 3, avgPoints: 5 }),
        expect.objectContaining({ name: 'Chelsea FC', currentPlayed: 1, currentPoints: 0, avgPoints: 2 }),
        expect.objectContaining({ name: 'Everton FC', currentPlayed: 0, currentPoints: 0, avgPoints: 1 }),
      ]),
    })
    const inPlay = await forecast('IN_PLAY', { fullTime: { home: 1, away: 0 } })
    const paused = await forecast('PAUSED', { fullTime: { home: 1, away: 1 } })
    expect(inPlay).toEqual(beforeKickoff)
    expect(paused).toEqual(beforeKickoff)

    const finished = await forecast('FINISHED', { fullTime: { home: 2, away: 0 } })
    expect(finished).toMatchObject({
      matchesPlayed: 2, matchesRemaining: 2,
      teams: expect.arrayContaining([
        expect.objectContaining({ name: 'Chelsea FC', currentPlayed: 2, currentPoints: 3, currentGD: 1, avgPoints: 4 }),
        expect.objectContaining({ name: 'Arsenal FC', currentPlayed: 2, currentPoints: 3, currentGD: -1, avgPoints: 4 }),
      ]),
    })

    getCompetitionStandings.mockResolvedValueOnce({ data: { standings: [{ type: 'TOTAL', table: [
      { team: arsenal, position: 2, playedGames: 2, points: 0, goalsFor: 2, goalsAgainst: 3, goalDifference: -1 },
      { team: chelsea, position: 1, playedGames: 2, points: 3, goalsFor: 3, goalsAgainst: 2, goalDifference: 1 },
      { team: everton, position: 3, playedGames: 0, points: 0, goalsFor: 0, goalsAgainst: 0, goalDifference: 0 },
      { team: liverpool, position: 4, playedGames: 0, points: 0, goalsFor: 0, goalsAgainst: 0, goalDifference: 0 },
    ] }] } })
    const official = await forecast('FINISHED', { fullTime: { home: 2, away: 0 } })
    expect(official.teams[1]).toMatchObject({ teamId: arsenal.id, currentPosition: 2, currentPoints: 0, avgPoints: 1 })
  } finally {
    random.mockRestore()
    provider.mockRestore()
    jest.useRealTimers()
  }
})
