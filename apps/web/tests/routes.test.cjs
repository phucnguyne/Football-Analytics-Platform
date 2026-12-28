jest.mock('@/lib/request-budget', () => ({ reserveProviderRequest: async () => true }))
const { NextRequest } = require('next/server')

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@app/database/src/client', () => ({
  __esModule: true,
  default: {
    $queryRaw: jest.fn().mockResolvedValue([]),
    player: { findUnique: jest.fn() },
    playerSeasonSnapshot: { findMany: jest.fn().mockResolvedValue([]) },
    playerOptaSeason: { findMany: jest.fn().mockResolvedValue([]) },
    playerMatchStat: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
    },
    soccerDataPlayerMatchStat: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
    },
    playerPitchPoint: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
    team: { findMany: jest.fn(), findUnique: jest.fn() },
    season: { findFirst: jest.fn(), findUnique: jest.fn() },
    match: { findMany: jest.fn(), count: jest.fn() },
    user: { findUnique: jest.fn() },
    liveFeedState: { findUnique: jest.fn().mockResolvedValue(null) },
    favorite: { findMany: jest.fn() },
    prediction: { findMany: jest.fn() },
  },
}))

jest.mock('@/services/player.service', () => ({ searchPlayers: jest.fn() }))
jest.mock('@/lib/auth', () => ({ getUserId: jest.fn() }))
jest.mock('@/lib/env', () => ({ env: {} }))
jest.mock('@/lib/api-football', () => ({
  apiFootballSeasonYear: jest.fn(() => 2026),
  getApiFootballLeagueId: jest.fn((code) => ({ PL: 39 })[code]),
  getPlayerSeasonMetricsForTeam: jest.fn(),
  getFixturePlayerPerformance: jest.fn(),
  resolveApiFootballFixtureId: jest.fn(),
  resolveApiFootballPlayerId: jest.fn(),
  getPlayerCareerTeams: jest.fn(),
}))
jest.mock('@/lib/statsbomb', () => ({ readStatsBombEvents: jest.fn() }))

const prisma = require('@app/database/src/client').default
const { searchPlayers } = require('@/services/player.service')
const { getUserId } = require('@/lib/auth')
const search = require('@/app/api/search/route')
const persons = require('@/app/api/persons/route')
const compare = require('@/app/api/persons/compare/route')
const matches = require('@/app/api/matches/route')
const teamMatches = require('@/app/api/teams/[teamId]/matches/route')
const dashboard = require('@/app/api/dashboard/route')
const matchPrediction = require('@/app/api/predictions/matches/[matchId]/route')
const form = require('@/app/api/persons/[playerId]/form/route')
const profile = require('@/app/api/persons/[playerId]/route')
const similar = require('@/app/api/persons/[playerId]/similar/route')
const heatmap = require('@/app/api/persons/[playerId]/heatmap/route')
const career = require('@/app/api/persons/[playerId]/career/route')
const competitionTeams = require('@/app/api/competitions/[competition]/teams/route')
const { isPremierLeaguePerson } = require('@/lib/resolve-competition-season')
const apiFootball = require('@/lib/api-football')
const { premierLeaguePlayerWhere } = require('@/lib/competition-seasons')

function request(path, init) {
  return new NextRequest(new URL(path, 'http://localhost'), init)
}

test('player profile and similarities use the imported historical season and a same-position cohort', async () => {
  const target = { id: 1, name: 'Verified Player', position: 'FORWARD' }
  const peers = [
    { player: target, team: { id: 10, name: 'Prior Club' }, metrics: { minutesPlayed: 900, shotsPer90: 2, tacklesPer90: 1, interceptions: 0.5 } },
    { player: { id: 2, name: 'Peer', position: 'FORWARD' }, team: { id: 20 }, metrics: { minutesPlayed: 900, shotsPer90: 3, tacklesPer90: 1, interceptions: 0.4 } },
    { player: { id: 3, name: 'Limited Minutes', position: 'FORWARD' }, team: { id: 30 }, metrics: { minutesPlayed: 20, shotsPer90: 4, tacklesPer90: 2, interceptions: 1 } },
  ]
  const snapshot = { season: { year: 2024 }, seasonId: 8, teamId: 10, metrics: peers[0].metrics }
  prisma.player.findUnique
    .mockResolvedValueOnce({ ...target, teams: [{ to: null, team: { id: 30, seasons: [{ seasonId: 7 }] } }], stats: null })
    .mockResolvedValueOnce({ ...target, teams: [{ teamId: 30 }], stats: null })
  prisma.playerSeasonSnapshot.findMany.mockResolvedValueOnce([snapshot]).mockResolvedValueOnce(peers)
    .mockResolvedValueOnce([snapshot]).mockResolvedValueOnce(peers)
  prisma.$queryRaw.mockResolvedValueOnce([{
    exportedAt: new Date('2026-11-30T10:13:16Z'), matchesPlayed: 11, minutesPlayed: 917,
    team: 'Current Club', season: 2026, metrics: { blocks: 5, recoveries: 45 },
  }])
  const context = { params: Promise.resolve({ playerId: '1' }) }

  const result = await profile.GET(request('/api/persons/1'), context)
  expect(await result.json()).toMatchObject({
    statsSource: 'api-football', statsSeason: 2024, statsTeam: 'Prior Club',
    stats: { minutesPlayed: 900, dataSource: 'REAL' },
    optaSeason: { team: 'Current Club', season: 2026, matchesPlayed: 11, metrics: { blocks: 5, recoveries: 45 } },
    positionalAverages: { shotsPer90: 3, xG: null },
  })
  const comparison = await similar.GET(request('/api/persons/1/similar'), context)
  expect(await comparison.json()).toMatchObject({
    statsSeason: 2024, statsSource: 'api-football', similarPlayers: [{ id: 2 }],
  })
  expect(prisma.playerSeasonSnapshot.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { seasonId: 8, player: { position: 'FORWARD' } },
  }))
  expect(apiFootball.getPlayerSeasonMetricsForTeam).not.toHaveBeenCalled()
})

test('latest saved form is returned without provider calls and retains its source and match side', async () => {
  prisma.player.findUnique.mockResolvedValueOnce({ name: 'Verified Player', teams: [] })
  prisma.playerMatchStat.findMany.mockResolvedValueOnce([{
    source: 'HIGHLIGHTLY', teamId: 2, minutes: 71, rating: 7.2, goals: 0, assists: 1, xG: null, xA: 0.5, keyPasses: 3, tackles: 2,
    match: {
      id: 8, utcDate: new Date('2026-11-02T19:00Z'),
      homeTeam: { id: 1, name: 'Home' }, awayTeam: { id: 2, name: 'Away' },
      score: { winner: 'AWAY', homeTeamGoals: 0, awayTeamGoals: 1 },
    },
  }])
  prisma.match.findMany.mockResolvedValueOnce([])
  const result = await form.GET(request('/api/persons/1/form'), { params: Promise.resolve({ playerId: '1' }) })
  expect(await result.json()).toMatchObject({
    source: 'highlightly', matches: [{ isHome: false, result: 'W', minutes: 71, xG: null, xA: 0.5 }],
  })
  expect(apiFootball.getFixturePlayerPerformance).not.toHaveBeenCalled()
})

test('recent player form joins verified metrics once per match and compares recent rating windows', async () => {
  prisma.player.findUnique.mockResolvedValueOnce({ name: 'Verified Player', teams: [] })
  const ratings = [9, 5, 5, 7, 7, 8]
  const recorded = ratings.map((rating, index) => {
    const matchId = index + 1
    return {
      matchId, teamId: 2, minutes: 90, rating, source: 'HIGHLIGHTLY',
      goals: 0, assists: null, xG: null, xA: null, keyPasses: null, tackles: null,
      match: { id: matchId, utcDate: new Date(`2026-11-0${matchId}T19:00Z`),
        homeTeam: { id: 1, name: 'Home', crest: 'https://crests.football-data.org/57.png' },
        awayTeam: { id: 2, name: 'Away' }, score: { winner: 'AWAY', homeTeamGoals: 0, awayTeamGoals: 1 } },
    }
  })
  prisma.playerMatchStat.findMany.mockResolvedValueOnce(recorded)
  prisma.soccerDataPlayerMatchStat.findMany.mockResolvedValueOnce([
    { ...recorded[5], rating: null, goals: null, assists: 1, xG: 0, xA: 0.51 },
  ])
  prisma.match.findMany.mockResolvedValueOnce([])
  const response = await form.GET(request('/api/persons/1/form'), { params: Promise.resolve({ playerId: '1' }) })
  const result = await response.json()
  expect(result.source).toBe('mixed')
  expect(result.matches.map(({ matchId }) => matchId)).toEqual([1, 2, 3, 4, 5, 6])
  expect(result.matches.at(-1)).toMatchObject({
    rating: 8, goals: 0, assists: 1, xG: 0, xA: 0.51, opponent: { crest: 'https://crests.football-data.org/57.png' },
  })
  expect(result.summary).toMatchObject({ trend: 'UP', last5Rating: 6.4, totalAssistsLast5: null })
})

test('player shot map keeps source and coverage distinct from action events', async () => {
  prisma.playerPitchPoint.findFirst.mockResolvedValueOnce({ season: 2026, source: 'UNDERSTAT_SHOTS' })
  prisma.playerPitchPoint.findMany.mockResolvedValueOnce([
    { x: 84, y: 60, xG: 0.2, externalMatchId: '10' },
    { x: 90, y: 40, xG: null, externalMatchId: '10' },
  ])
  const result = await heatmap.GET(request('/api/persons/1/heatmap?view=shots'), { params: Promise.resolve({ playerId: '1' }) })
  expect(await result.json()).toMatchObject({
    source: 'understat-shots', available: true, season: 2026, matchCount: 1,
    points: [{ x: 84, y: 60, xG: 0.2 }, { x: 90, y: 40, xG: null }],
  })
  expect(prisma.playerPitchPoint.findFirst).toHaveBeenCalledWith(expect.objectContaining({
    where: { playerId: 1, player: premierLeaguePlayerWhere, source: { in: ['UNDERSTAT_SHOTS', 'SOCCER_DATA_SHOTS'] } },
  }))
})

test('touch maps retain their season, source and distinct match count', async () => {
  prisma.playerPitchPoint.findFirst.mockResolvedValueOnce({ season: 2026, source: 'SOCCER_DATA_TOUCHES' })
  prisma.playerPitchPoint.findMany.mockResolvedValueOnce([
    { source: 'SOCCER_DATA_TOUCHES', x: 11, y: 40, xG: null, externalMatchId: '10' },
    { source: 'SOCCER_DATA_TOUCHES', x: 43, y: 63, xG: null, externalMatchId: '10' },
    { source: 'SOCCER_DATA_TOUCHES', x: 11, y: 40, xG: null, externalMatchId: '11' },
  ])
  const result = await heatmap.GET(request('/api/persons/1/heatmap'), { params: Promise.resolve({ playerId: '1' }) })
  expect(await result.json()).toMatchObject({ source: 'soccer-data-touches', available: true, season: 2026, matchCount: 2 })
  expect(prisma.playerPitchPoint.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
    where: { playerId: 1, player: premierLeaguePlayerWhere, source: { in: ['WYSCOUT_OPEN_DATA', 'SOCCER_DATA_TOUCHES', 'PITCH_API_ACTIONS'] }, season: 2026 },
  }))
})

test('a PitchAPI heatmap keeps action counts and chooses one source for the season', async () => {
  prisma.playerPitchPoint.findFirst.mockResolvedValueOnce({ season: 2026, source: 'SOCCER_DATA_TOUCHES' })
  prisma.playerPitchPoint.findMany.mockResolvedValueOnce([
    { source: 'SOCCER_DATA_TOUCHES', x: 80, y: 40, count: 1, xG: null, externalMatchId: '11' },
    { source: 'PITCH_API_ACTIONS', x: 11, y: 40, count: 6, xG: null, externalMatchId: '10' },
    { source: 'PITCH_API_ACTIONS', x: 11, y: 40, count: 4, xG: null, externalMatchId: '11' },
    { source: 'PITCH_API_ACTIONS', x: 22, y: 50, count: 5, xG: null, externalMatchId: '11' },
  ])
  const result = await heatmap.GET(request('/api/persons/1/heatmap'), { params: Promise.resolve({ playerId: '1' }) })
  expect(await result.json()).toMatchObject({
    source: 'pitch-api-actions', available: true, season: 2026, matchCount: 2,
    points: [{ x: 11, y: 40, count: 10, intensity: 1 }, { x: 22, y: 50, count: 5, intensity: 0.5 }],
  })
})

test('a player shot map combines verified fixtures and uses one provider per fixture', async () => {
  prisma.playerPitchPoint.findFirst.mockResolvedValueOnce({ season: 2026, source: 'SOCCER_DATA_SHOTS' })
  prisma.playerPitchPoint.findMany.mockResolvedValueOnce([
    { source: 'SOCCER_DATA_SHOTS', x: 83, y: 45, xG: 0.2, externalMatchId: '10' },
    { source: 'UNDERSTAT_SHOTS', x: 81, y: 44, xG: 0.2, externalMatchId: '10' },
    { source: 'UNDERSTAT_SHOTS', x: 88, y: 37, xG: 0.3, externalMatchId: '10' },
    { source: 'SOCCER_DATA_SHOTS', x: 90, y: 52, xG: null, externalMatchId: '11' },
  ])
  const result = await heatmap.GET(request('/api/persons/1/heatmap?view=shots'), { params: Promise.resolve({ playerId: '1' }) })
  expect(await result.json()).toMatchObject({
    source: 'verified-shot-sources', matchCount: 2, season: 2026,
    points: [{ x: 81, y: 44 }, { x: 88, y: 37 }, { x: 90, y: 52 }],
  })
})

test('a transferred player uses the current club match sample when the latest other-club match has another source', async () => {
  const player = { id: 1, name: 'Verified Player', position: 'DEFENDER' }
  const current = { id: 20, name: 'Current Club' }
  const former = { id: 10, name: 'Former Club' }
  prisma.player.findUnique.mockResolvedValueOnce({ ...player, teams: [{ to: null, team: { ...current, seasons: [{ seasonId: 7 }] } }], stats: null })
  prisma.playerSeasonSnapshot.findMany.mockResolvedValueOnce([{
    season: { year: 2026 }, seasonId: 7, teamId: former.id, metrics: { recoveries: 50, minutesPlayed: 990 },
  }])
  const season = { seasonId: 7, season: { year: 2026 }, utcDate: new Date('2026-11-22T16:00:00Z') }
  prisma.playerMatchStat.findFirst.mockResolvedValueOnce({ source: 'HIGHLIGHTLY', teamId: former.id, match: season })
  prisma.soccerDataPlayerMatchStat.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ teamId: current.id, match: season })
  prisma.soccerDataPlayerMatchStat.findMany.mockResolvedValueOnce([
    { player, playerId: player.id, teamId: former.id, minutes: 90, recoveries: 19, match: { homeTeam: former, awayTeam: { id: 11 } } },
    { player, playerId: player.id, teamId: current.id, minutes: 90, recoveries: 0, clearances: 2, match: { homeTeam: { id: 21 }, awayTeam: current } },
  ])
  const result = await profile.GET(request('/api/persons/1'), { params: Promise.resolve({ playerId: '1' }) })
  expect(await result.json()).toMatchObject({ statsSource: 'soccer-data', statsTeamId: current.id, statsSeason: 2026,
    stats: { matchesPlayed: 1, recoveries: 0, clearances: 2 } })
  expect(prisma.soccerDataPlayerMatchStat.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({
    where: { playerId: player.id, teamId: current.id, match: { league: { name: 'Premier League' }, seasonId: 7, status: 'FINISHED' } },
  }))
})

test('global search returns bounded, grouped results with links backed by entity IDs', async () => {
  searchPlayers.mockResolvedValue({ data: { players: [{ id: 4, name: 'Player', team: { name: 'Arsenal' } }] } })
  prisma.team.findMany.mockResolvedValue([{ id: 1, name: 'Arsenal' }])
  prisma.match.findMany.mockResolvedValue([{
    id: 3,
    homeTeam: { name: 'Arsenal' },
    awayTeam: { name: 'Liverpool' },
    league: { name: 'Premier League' },
    utcDate: new Date('2026-12-01T20:00:00.000Z'),
  }])
  const response = await search.GET(request('/api/search?query=Arsenal'))
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    players: [{ id: 4, name: 'Player', team: { name: 'Arsenal' } }],
    teams: [{ id: 1, name: 'Arsenal' }],
    matches: [{ id: 3, home: 'Arsenal', away: 'Liverpool', league: 'Premier League', utcDate: '2026-12-01T20:00:00.000Z' }],
  })
  expect(searchPlayers).toHaveBeenCalledWith({ query: 'Arsenal', limit: 5 })
  expect(prisma.match.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 5 }))
})

test('search rejects a short query before reaching persistence', async () => {
  expect((await search.GET(request('/api/search?query=a'))).status).toBe(400)
  expect(searchPlayers).not.toHaveBeenCalled()
  expect(prisma.team.findMany).not.toHaveBeenCalled()
})

test('persons route trims input, limits result counts, and retains its cache policy', async () => {
  searchPlayers.mockResolvedValue({ data: { players: [] }, cache: 'short' })
  const response = await persons.GET(request('/api/persons?query=%20Son%20&limit=100'))
  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toContain('s-maxage=60')
  expect(searchPlayers).toHaveBeenCalledWith({ query: 'Son', limit: 50, teamId: undefined })
})

test('player comparison logs a correlation ID and omits raw database errors', async () => {
  const error = new Error('The column player_stats.dataSource does not exist')
  const log = jest.spyOn(console, 'error').mockImplementation(() => {})
  prisma.player.findUnique.mockRejectedValue(error)
  try {
    const response = await compare.GET(request('/api/persons/compare?p1=1&p2=2'))
    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({ error: 'Unable to compare players' })
    expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({ event: 'player_compare_failed', status: 502, requestId: expect.any(String) })
    expect(log.mock.calls[0][0]).not.toContain(error.message)
  } finally {
    log.mockRestore()
  }
})

test.each([
  ['FORWARD', 'GOALKEEPER', 'incompatiblePositions'],
  ['GOALKEEPER', 'MIDFIELDER', 'incompatiblePositions'],
  ['FORWARD', null, 'positionUnavailable'],
])('comparison validates %s and %s before loading stats', async (position1, position2, error) => {
  prisma.player.findUnique
    .mockResolvedValueOnce({ id: 1, name: 'First', position: position1 })
    .mockResolvedValueOnce({ id: 2, name: 'Second', position: position2 })

  const response = await compare.GET(request('/api/persons/compare?p1=1&p2=2'))
  expect(response.status).toBe(422)
  expect(await response.json()).toEqual({ error })
  expect(prisma.playerMatchStat.findMany).not.toHaveBeenCalled()
  expect(apiFootball.getPlayerSeasonMetricsForTeam).not.toHaveBeenCalled()
})

test('requests only identity fields for a preselected player', async () => {
  const player = { id: 1, name: 'First', position: 'FORWARD', photo: null }
  const team = { id: 10, name: 'Club A', shortName: 'Club A', crest: null }
  prisma.player.findUnique.mockResolvedValueOnce({ ...player, teams: [{ team: { ...team, seasons: [{ seasonId: 7 }] } }] })
  const response = await profile.GET(request('/api/persons/1?view=identity'), { params: Promise.resolve({ playerId: '1' }) })
  expect(await response.json()).toEqual({ ...player, team })
  expect(prisma.playerMatchStat.findMany).not.toHaveBeenCalled()
  expect(apiFootball.getPlayerSeasonMetricsForTeam).not.toHaveBeenCalled()
})

test('historical EPL players have no current club link when the club is outside the current EPL season', async () => {
  prisma.player.findUnique.mockResolvedValueOnce({ id: 1, name: 'Former EPL Player', position: 'FORWARD',
    teams: [{ to: null, rosterCurrent: true, team: { id: 10, name: 'Former EPL Club', seasons: [] } }] })
  const response = await profile.GET(request('/api/persons/1?view=identity'), { params: Promise.resolve({ playerId: '1' }) })
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ name: 'Former EPL Player', team: null })
})

test('unrecorded players in a non-EPL league are rejected even if their club has historic EPL appearances', async () => {
  expect(await isPremierLeaguePerson({ currentTeam: { id: 10, runningCompetitions: [{ code: 'ELC' }] } })).toBe(false)
  expect(prisma.team.findUnique).not.toHaveBeenCalled()
})

test('the EPL teams fallback only returns club fields, excluding other competitions and raw squads', async () => {
  prisma.season.findFirst.mockResolvedValueOnce(null)
  const originalFetch = global.fetch
  global.fetch = jest.fn().mockResolvedValue(Response.json({ competition: { code: 'PL' }, teams: [{
    id: 57, name: 'Arsenal', shortName: 'Arsenal', runningCompetitions: [{ code: 'PL' }, { code: 'CL' }], squad: [{ id: 1 }],
  }] }))
  try {
    const response = await competitionTeams.GET(request('/api/competitions/PL/teams'), { params: Promise.resolve({ competition: 'PL' }) })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ teams: [{ id: 57, name: 'Arsenal', shortName: 'Arsenal', tla: 'Arsenal', crest: null, founded: null, venue: null }] })
  } finally {
    global.fetch = originalFetch
  }
})

test('comparison requests the selected clubs for the same season and withholds unverified fallback stats', async () => {
  prisma.player.findUnique
    .mockResolvedValueOnce({ id: 1, name: 'First', position: 'FORWARD', teams: [], stats: { dataSource: null, goals: 12 } })
    .mockResolvedValueOnce({ id: 2, name: 'Second', position: 'FORWARD', teams: [], stats: { dataSource: null, goals: 9 } })
  prisma.team.findUnique
    .mockResolvedValueOnce({ id: 10, name: 'Club A' })
    .mockResolvedValueOnce({ id: 20, name: 'Club B' })
  apiFootball.getPlayerSeasonMetricsForTeam.mockResolvedValue(null)

  const response = await compare.GET(request('/api/persons/compare?p1=1&p2=2&p1TeamId=10&p2TeamId=20'))
  expect(apiFootball.getPlayerSeasonMetricsForTeam).toHaveBeenCalledWith('First', 'Club A', 2026, 39)
  expect(apiFootball.getPlayerSeasonMetricsForTeam).toHaveBeenCalledWith('Second', 'Club B', 2026, 39)
  expect(await response.json()).toMatchObject({
    player1: { team: { id: 10 }, stats: null },
    player2: { team: { id: 20 }, stats: null },
    statsProvenance: 'unavailable',
  })
})

test.each([
  ['FORWARD', 'FORWARD'], ['DEFENDER', 'MIDFIELDER'], ['MIDFIELDER', 'FORWARD'], ['FORWARD', 'DEFENDER'],
])('comparison of %s and %s uses the latest shared recorded season without calling a provider', async (position1, position2) => {
  prisma.player.findUnique
    .mockResolvedValueOnce({ id: 1, name: 'First', position: position1, teams: [{ team: { id: 10, name: 'Club A' } }], stats: null })
    .mockResolvedValueOnce({ id: 2, name: 'Second', position: position2, teams: [{ team: { id: 20, name: 'Club B' } }], stats: null })
  const league = { name: 'Premier League' }
  prisma.playerSeasonSnapshot.findMany.mockResolvedValueOnce([
    { season: { year: 2025, league }, metrics: { matchesPlayed: 24 } },
    { season: { year: 2024, league }, metrics: { matchesPlayed: 22 } },
  ]).mockResolvedValueOnce([{ season: { year: 2024, league }, metrics: { matchesPlayed: 28 } }])
  const response = await compare.GET(request('/api/persons/compare?p1=1&p2=2&p1TeamId=10&p2TeamId=20'))
  expect(response.status).toBe(200)
  expect(apiFootball.getPlayerSeasonMetricsForTeam).not.toHaveBeenCalled()
  expect(prisma.team.findUnique).not.toHaveBeenCalled()
  expect(await response.json()).toMatchObject({
    statsSeason: 2024, statsSource: 'API-Football', comparable: true, metricsAvailable: true,
    player1: { position: position1, stats: { matchesPlayed: 22 } },
    player2: { position: position2, stats: { matchesPlayed: 28 } },
  })
})

test('comparison keeps recorded goalkeeper saves when another match lacks that metric', async () => {
  prisma.player.findUnique
    .mockResolvedValueOnce({ id: 1, name: 'First', position: 'GOALKEEPER', teams: [{ team: { id: 10, name: 'Club A' } }] })
    .mockResolvedValueOnce({ id: 2, name: 'Second', position: 'GOALKEEPER', teams: [{ team: { id: 20, name: 'Club B' } }] })
  const match = { season: { id: 1, year: 2026, league: { name: 'Premier League' } } }
  const appearance = { source: 'HIGHLIGHTLY', match, minutes: 90 }
  prisma.playerMatchStat.findMany.mockResolvedValueOnce([
    { ...appearance, saves: null, goalsConceded: 3 },
    { ...appearance, saves: 6, goalsConceded: 1 },
  ]).mockResolvedValueOnce([{ ...appearance, saves: 4, goalsConceded: 0 }])
  const response = await compare.GET(request('/api/persons/compare?p1=1&p2=2&p1TeamId=10&p2TeamId=20'))
  expect(await response.json()).toMatchObject({
    comparable: true, statsSource: 'Highlightly',
    player1: { stats: { matchesPlayed: 2, saves: 6, savesPer90: 6, savePercentage: 85.71,
      metricMatches: { saves: 1, savesPer90: 1, savePercentage: 1 } } },
    player2: { stats: { saves: 4, savesPer90: 4, savePercentage: 100 } },
  })
})

test.each([true, false])('Opta metrics require the same export for direct comparison (%s)', async sameExport => {
  prisma.player.findUnique
    .mockResolvedValueOnce({ id: 1, name: 'First', position: 'DEFENDER', teams: [{ team: { id: 10, name: 'Club A' } }] })
    .mockResolvedValueOnce({ id: 2, name: 'Second', position: 'DEFENDER', teams: [{ team: { id: 20, name: 'Club B' } }] })
  const season = { year: 2026, league: { name: 'Premier League' } }
  const exportedAt = new Date('2026-12-05T12:00:00Z')
  prisma.playerOptaSeason.findMany.mockResolvedValueOnce([
    { season, exportedAt, matchesPlayed: 3, minutesPlayed: 180, metrics: { tacklesTotal: 8, interceptionsTotal: 0, xGTotal: 1 } },
  ]).mockResolvedValueOnce([{
    season, exportedAt: sameExport ? exportedAt : new Date('2026-12-06T12:00:00Z'),
    matchesPlayed: 2, minutesPlayed: 180, metrics: { tacklesTotal: 6, interceptionsTotal: 2 },
  }])
  apiFootball.getPlayerSeasonMetricsForTeam.mockResolvedValue(null)
  const response = await compare.GET(request('/api/persons/compare?p1=1&p2=2&p1TeamId=10&p2TeamId=20&p1Competition=PL&p2Competition=PL'))
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({
    comparable: sameExport, statsSource: sameExport ? 'Opta' : null,
    player1: { stats: { tacklesTotal: 8, tacklesPer90: 4, interceptionsTotal: 0, xG: 0.5, progressivePasses: null },
      statsContext: { source: 'Opta', season: 2026, exportedAt: exportedAt.toISOString() } },
    player2: { stats: { tacklesPer90: 3, interceptionsTotal: 2, savesPer90: null } },
  })
  expect(prisma.playerOptaSeason.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ playerId: 1, teamId: 10 }),
  }))
})

test('comparison uses recorded appearances for a legacy league ID and retains one-sided statistics', async () => {
  const first = { id: 1, name: 'First', position: 'FORWARD', teams: [{ team: { id: 10, name: 'Club A' } }] }
  const second = { id: 2, name: 'Second', position: 'FORWARD', teams: [{ team: { id: 20, name: 'Club B' } }] }
  const season = { id: 1, year: 2026, league: { name: 'Premier League' } }
  const appearance = { source: 'HIGHLIGHTLY', match: { season }, minutes: 90, goals: 0, assists: 1, shots: 3, passes: 40, passesCompleted: 30 }
  const path = '/api/persons/compare?p1=1&p2=2&p1Competition=PL&p2Competition=PL'
  prisma.player.findUnique.mockResolvedValueOnce(first).mockResolvedValueOnce(second)
  prisma.playerMatchStat.findMany.mockResolvedValueOnce([appearance]).mockResolvedValueOnce([appearance])
  const shared = await compare.GET(request(path))
  expect(await shared.json()).toMatchObject({
    comparable: true, statsSource: 'Highlightly', statsSeason: 2026,
    player1: { stats: { matchesPlayed: 1, goals: 0, shotsPer90: 3, passCompletion: 75 } },
  })
  expect(prisma.playerMatchStat.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
    match: { league: { name: 'Premier League' }, status: 'FINISHED', season: { is: { league: { name: 'Premier League' } } } },
  }) }))
  expect(apiFootball.getPlayerSeasonMetricsForTeam).not.toHaveBeenCalled()

  prisma.player.findUnique.mockResolvedValueOnce(first).mockResolvedValueOnce(second)
  prisma.playerMatchStat.findMany.mockResolvedValueOnce([appearance]).mockResolvedValueOnce([])
  const partial = await compare.GET(request(path))
  expect(await partial.json()).toMatchObject({
    comparable: false, verdict: null,
    player1: { stats: { assists: 1 }, statsContext: { source: 'Highlightly', coverage: 'matches' } },
    player2: { stats: null, statsContext: null },
  })
})

test('comparison aggregates recorded goalkeeper saves and keeps missing keeper stats null', async () => {
  prisma.player.findUnique
    .mockResolvedValueOnce({ id: 1, name: 'First', position: 'GOALKEEPER', teams: [{ team: { id: 10 } }] })
    .mockResolvedValueOnce({ id: 2, name: 'Second', position: 'GOALKEEPER', teams: [{ team: { id: 20 } }] })
  const match = { season: { id: 1, year: 2026, league: { name: 'Premier League' } } }
  const row = { source: 'HIGHLIGHTLY', match, minutes: 90, passes: 40, passesCompleted: 30, rating: 7.5 }
  prisma.playerMatchStat.findMany
    .mockResolvedValueOnce([{ ...row, saves: 3, goalsConceded: 0 }, { ...row, saves: 5, goalsConceded: 2 }])
    .mockResolvedValueOnce([{ ...row, saves: null, goalsConceded: null }])

  const response = await compare.GET(request('/api/persons/compare?p1=1&p2=2'))
  expect(await response.json()).toMatchObject({
    comparable: true, verdict: null,
    player1: { stats: { saves: 8, savesPer90: 4, savePercentage: 80, goalsConcededPer90: 1, passesPer90: 40, averageRating: 7.5 } },
    player2: { stats: { saves: null, savesPer90: null, savePercentage: null } },
  })
})

test('comparison rejects competitions outside Premier League before fetching players', async () => {
  const response = await compare.GET(request('/api/persons/compare?p1=1&p2=2&p1Competition=PD&p2Competition=BL1'))
  expect(response.status).toBe(404)
  expect(prisma.player.findUnique).not.toHaveBeenCalled()
  expect(apiFootball.getPlayerSeasonMetricsForTeam).not.toHaveBeenCalled()
})

test('matches route rejects an invalid status and serves live results without caching', async () => {
  expect((await matches.GET(request('/api/matches?competition=PD'))).status).toBe(404)
  expect((await matches.GET(request('/api/matches?status=INVALID'))).status).toBe(400)
  expect(prisma.match.findMany).not.toHaveBeenCalled()

  prisma.match.findMany.mockResolvedValue([])
  const response = await matches.GET(request('/api/matches'))
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  expect(await response.json()).toEqual({ matches: [] })
})

test('team match history validates identifiers, statuses and pagination before accessing the database', async () => {
  for (const [teamId, query] of [
    ['57oops', '?limit=1'], ['0', ''], ['2147483648', ''], ['57', '?limit=oops'],
    ['57', '?limit=-1'], ['57', '?limit=101'], ['57', '?offset=-1'], ['57', '?offset=1.5'],
    ['57', '?status=FINISHED,OTHER'],
  ]) {
    const result = await teamMatches.GET(request(`/api/teams/${teamId}/matches${query}`), { params: Promise.resolve({ teamId }) })
    expect(result.status).toBe(400)
  }
  expect(prisma.match.findMany).not.toHaveBeenCalled()
})

test('team match history returns bounded pages with a continuation offset', async () => {
  const fixture = {
    id: 100, utcDate: new Date('2026-12-01T20:00Z'), status: 'FINISHED',
    homeTeam: { id: 57, name: 'Arsenal', shortName: 'ARS' }, awayTeam: { id: 65, name: 'Man City', shortName: 'MCI' },
    league: { id: 2021, name: 'Premier League' }, score: null, season: { year: 2026 },
  }
  prisma.match.findMany.mockResolvedValueOnce([fixture, { ...fixture, id: 99 }]).mockResolvedValueOnce([])
  const context = { params: Promise.resolve({ teamId: '57' }) }
  const first = await teamMatches.GET(request('/api/teams/57/matches?limit=1&offset=0&status=FINISHED'), context)
  expect(first.status).toBe(200)
  expect(await first.json()).toMatchObject({ matches: [{ id: 100 }], nextOffset: 1 })
  expect(prisma.match.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 0, take: 2 }))
  const second = await teamMatches.GET(request('/api/teams/57/matches?limit=1&offset=1'), context)
  expect(await second.json()).toEqual({ matches: [], nextOffset: null })
  expect(prisma.match.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ skip: 1, take: 2 }))
})

test('live feed can include only recent finished fixtures that have scores', async () => {
  prisma.match.findMany.mockResolvedValue([])
  await matches.GET(request('/api/matches?status=IN_PLAY,PAUSED&recentResults=true'))
  expect(prisma.match.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { league: { name: 'Premier League' }, OR: [
      { status: { in: ['IN_PLAY', 'PAUSED'] } },
      { status: 'FINISHED', utcDate: { gte: expect.any(Date) }, score: { isNot: null } },
    ] },
  }))
})

test('concurrent live viewers share one database read and a newer snapshot expires promptly', async () => {
  const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 5000)
  prisma.match.findMany.mockResolvedValue([])
  const path = '/api/matches?status=IN_PLAY,PAUSED&recentResults=true'
  try {
    const responses = await Promise.all([matches.GET(request(path)), matches.GET(request(path))])
    expect(prisma.match.findMany).toHaveBeenCalledTimes(1)
    expect(responses.map((response) => response.status)).toEqual([200, 200])
    now.mockReturnValue(Date.now() + 1001)
    await matches.GET(request(path))
    expect(prisma.match.findMany).toHaveBeenCalledTimes(2)
  } finally {
    now.mockRestore()
  }
})

test('player form uses the match score and real away-team appearance', async () => {
  prisma.player.findUnique.mockResolvedValue({ name: 'Player', teams: [{ teamId: 2 }] })
  prisma.match.findMany.mockResolvedValue([{
    id: 8, utcDate: new Date('2026-11-02T19:00Z'),
    homeTeam: { id: 1, name: 'Home', shortName: 'Home' },
    awayTeam: { id: 2, name: 'Away', shortName: 'Away' },
    score: { homeTeamGoals: 1, awayTeamGoals: 3, winner: 'AWAY' },
    lineups: [],
  }])
  apiFootball.resolveApiFootballPlayerId.mockResolvedValue(9)
  apiFootball.resolveApiFootballFixtureId.mockResolvedValue(17)
  apiFootball.getFixturePlayerPerformance.mockResolvedValue({
    isHome: false, minutes: 71, rating: 7.1, goals: 1, assists: null, keyPasses: null, tackles: null,
  })
  const response = await form.GET(request('/api/persons/3/form'), { params: Promise.resolve({ playerId: '3' }) })
  expect(await response.json()).toMatchObject({
    source: 'api-football',
    matches: [{ result: 'W', isHome: false, opponent: { id: 1 }, score: '1 - 3', minutes: 71, goals: 1, xG: null, xA: null }],
    summary: { totalAssistsLast5: null },
  })
})

test('player career does not use unverified stats or invent a timeline on database failure', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {})
  const getCareer = () => career.GET(request('/api/persons/3/career'), { params: Promise.resolve({ playerId: '3' }) })
  try {
    prisma.player.findUnique.mockResolvedValue({
      name: 'Player',
      teams: [{ from: null, to: null, team: { id: 2, name: 'Real Club', seasons: [] } }],
      stats: { dataSource: null, goals: 10 },
    })
    apiFootball.resolveApiFootballPlayerId.mockResolvedValue(null)
    expect(await (await getCareer()).json()).toEqual({
      clubs: [{ id: 2, name: 'Real Club', from: null, to: null, seasons: [], source: 'database' }],
      seasonStats: null,
    })
    prisma.player.findUnique.mockRejectedValue(new Error('offline'))
    expect((await getCareer()).status).toBe(503)
  } finally {
    log.mockRestore()
  }
})

test('player career keeps verified EPL details and only names for other clubs', async () => {
  prisma.player.findUnique.mockResolvedValueOnce({
    name: 'Player', stats: null,
    teams: [
      { from: new Date('2025-07-15T00:00Z'), to: null, team: { id: 2, name: 'Arsenal FC', seasons: [
        { season: { startDate: new Date('2025-08-01'), endDate: new Date('2026-05-30') } },
      ] } },
      { from: new Date('2020-07-01'), to: new Date('2021-05-31'), team: { id: 8, name: 'Outside Club', seasons: [] } },
    ],
    seasonSnapshots: [{ season: { year: 2023 }, team: { id: 9, name: 'Former Club' }, metrics: { minutesPlayed: 100 } }],
    soccerDataMatchStats: [{ teamId: 2, match: {
      season: { year: 2026 }, homeTeam: { id: 7, name: 'Opponent' }, awayTeam: { id: 2, name: 'Arsenal FC' },
    } }],
  })
  apiFootball.resolveApiFootballPlayerId.mockResolvedValueOnce(12)
  apiFootball.getPlayerCareerTeams.mockResolvedValueOnce([
    { team: { id: 42, name: 'Arsenal' }, seasons: [2025] },
    { team: { id: 14, name: 'Debut Club' }, seasons: [2022] },
  ])
  const result = await career.GET(request('/api/persons/3/career'), { params: Promise.resolve({ playerId: '3' }) })
  expect(await result.json()).toMatchObject({ clubs: [
    { id: 2, name: 'Arsenal FC', from: '2025-07-15T00:00:00.000Z', seasons: [2026] },
    { id: 9, name: 'Former Club', seasons: [2023] },
    { id: 8, name: 'Outside Club', from: null, to: null, seasons: [], source: 'database' },
    { id: 14, name: 'Debut Club', from: null, to: null, seasons: [], source: 'api-football' },
  ] })
  expect(prisma.player.findUnique).toHaveBeenCalledWith(expect.objectContaining({ select: expect.objectContaining({
    seasonSnapshots: expect.objectContaining({ where: { season: { league: { name: 'Premier League' } } } }),
    soccerDataMatchStats: expect.objectContaining({ where: expect.objectContaining({ match: { league: { name: 'Premier League' }, status: 'FINISHED' } }) }),
  }) }))
})

test('dashboard rejects an anonymous request before reading favorites', async () => {
  getUserId.mockResolvedValue(null)
  expect((await dashboard.GET()).status).toBe(401)
  expect(prisma.favorite.findMany).not.toHaveBeenCalled()
})

test('dashboard returns club crests and current domestic ranks for followed teams', async () => {
  getUserId.mockResolvedValueOnce('user-1')
  prisma.user.findUnique.mockResolvedValueOnce({ displayName: 'Supporter', username: null, profileUpdatedAt: null })
  prisma.match.count.mockResolvedValueOnce(0)
  prisma.favorite.findMany.mockResolvedValueOnce([{ entityId: '12' }, { entityId: '36' }])
  prisma.team.findMany.mockResolvedValueOnce([
    { id: 12, name: 'First Club', shortName: 'First', crest: '/crest.png',
      standings: [{ position: 5, season: { league: { name: 'Premier League' } } }] },
    { id: 36, name: 'Other Club', shortName: 'Other', crest: null, standings: [] },
  ])
  prisma.match.findMany.mockResolvedValueOnce([])
  prisma.prediction.findMany.mockResolvedValueOnce([])

  const response = await dashboard.GET()
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  const result = await response.json()
  expect(result.profile).toEqual({ displayName: 'Supporter', nextEditAt: null })
  expect(result.teams).toEqual([
    { id: 12, name: 'First Club', shortName: 'First', crest: '/crest.png', standing: { position: 5, league: 'Premier League' } },
    { id: 36, name: 'Other Club', shortName: 'Other', crest: null, standing: null },
  ])
  const request = prisma.team.findMany.mock.calls[0][0]
  expect(request.where).toMatchObject({ id: { in: [12, 36] }, OR: expect.any(Array) })
  const rankQuery = request.select.standings
  expect(rankQuery.take).toBe(1)
  expect(rankQuery.where).toMatchObject({ type: 'TOTAL', season: { isCurrent: true } })
  expect(rankQuery.where.season.league).toEqual({ name: 'Premier League' })
})

test('personal predictions reject values outside the supported choices', async () => {
  getUserId.mockResolvedValue('user-1')
  const response = await matchPrediction.PUT(request('/api/predictions/matches/1', {
    method: 'PUT',
    body: JSON.stringify({ prediction: 'NEXT_GOAL' }),
  }), { params: Promise.resolve({ matchId: '1' }) })
  expect(response.status).toBe(400)
})
