jest.mock('@/lib/request-budget', () => ({ reserveProviderRequest: async () => true }))
const { NextRequest } = require('next/server')
const { resolveRosterPlayer, verifiedProviderLinks, resolvePremierLeagueSeason } = require('../../../packages/database/scripts/player-import-identity')
const { verifiedPitchProfile } = require('../../../packages/database/scripts/pitch-api-player-identity')
const { matchingPitchIdentity, resolveOfficialRosterIds } = require('@app/database/src/player-identities')

test('verified PitchAPI name aliases can resolve a different provider in the same dated club roster', () => {
  const player = { id: 1500000001, name: 'Juan Riquelme Angulo Caicedo',
    pitchApiAliases: [{ sourceId: 'p_0w0r86', name: 'Juan Riquelme Angulo' }],
    teams: [{ teamId: 71, from: new Date('2026-10-10'), to: null }] }
  const date = new Date('2026-12-20')
  const resolve = (roster, teamId, matchDate = date) => resolveRosterPlayer(roster, 'player_fkqf22g0zi9w',
    'Juan Riquelme Angulo', teamId, matchDate, new Map())
  expect(resolve([player], 71)).toBe(player)
  expect(resolve([player], 63)).toBeUndefined()
  expect(resolve([player], 71, new Date('2026-08-01'))).toBeUndefined()
  expect(resolve([player, { ...player, id: 1500000002 }], 71)).toBeUndefined()
})

test('the PitchAPI profile and confirmed lineup verify alternate IDs without conflating shirt numbers', () => {
  const profile = { id: 'p_heatmap', name: 'Juan Riquelme Angulo Caicedo', position_id: 3, country_code: 'ECU', shirt_number: '50' }
  const lineup = { id: 'p_lineup', name: 'Juan Riquelme Angulo', shirtNumber: 50 }
  const alternative = { ...profile, id: lineup.id, name: lineup.name }
  expect(verifiedPitchProfile(profile.id, profile.name, profile, lineup, alternative)).toMatchObject({
    player: { pitchApiId: profile.id, position: 'FORWARD', shirtNumber: 50 },
    alias: { sourceId: lineup.id, name: lineup.name },
  })
  expect(verifiedPitchProfile(profile.id, profile.name, profile, lineup, { ...alternative, shirt_number: '10' })).toBeUndefined()
  expect(verifiedPitchProfile(profile.id, profile.name, profile, lineup, { ...alternative, country_code: 'FRA' })).toBeUndefined()
  expect(verifiedPitchProfile(profile.id, profile.name, profile, lineup)).toBeUndefined()
})

test('an official roster ID is linked to the existing PitchAPI profile and conflicts remain unresolved', async () => {
  const player = { id: 1500000000, name: 'Macauley Zepa', pitchApiId: 'p_zepa', footballDataId: null,
    dateOfBirth: null, position: 'FORWARD', teams: [{ teamId: 63 }] }
  const official = { teamId: 63, player: { id: 123456, name: 'Macauley Zepa', position: 'FORWARD' } }
  expect(matchingPitchIdentity([player], official)).toBe(player)
  expect(matchingPitchIdentity([player], { ...official, teamId: 71 })).toBeUndefined()
  expect(matchingPitchIdentity([player, { ...player, id: 1500000001 }], official)).toBeUndefined()
  const juan = { ...player, name: 'Juan Riquelme Angulo Caicedo', pitchApiAliases: [{ name: 'Juan Riquelme Angulo' }] }
  expect(matchingPitchIdentity([juan], { ...official, player: { ...official.player, name: 'Juan Riquelme Angulo' } })).toBe(juan)
  const tx = { player: { findMany: jest.fn().mockResolvedValue([player]), update: jest.fn() } }
  expect((await resolveOfficialRosterIds(tx, [official])).get(official.player.id)).toBe(player.id)
  expect(tx.player.update).toHaveBeenCalledWith({ where: { id: player.id }, data: { footballDataId: official.player.id } })
  expect((await resolveOfficialRosterIds(tx, [official])).get(official.player.id)).toBe(player.id)
  expect(tx.player.update).toHaveBeenCalledTimes(1)
})

test('verified aliases match the correct provider player and dated club', () => {
  const player = { id: 150599, name: 'Emanuel Emegha', teams: [{ teamId: 61, from: null, to: null }] }
  const date = new Date('2026-11-21T15:00:00Z')
  expect(resolveRosterPlayer([player], 'player_ust10bewjj7d', 'Emmanuel Emegha', 61, date, new Map())).toBe(player)
  expect(resolveRosterPlayer([player], 'player_ust10bewjj7d', 'Emmanuel Emegha', 57, date, new Map())).toBeUndefined()
  const gabriel = { id: 23128, name: 'Gabriel Magalhães', teams: [{ teamId: 57, from: null, to: null }] }
  expect(resolveRosterPlayer([gabriel], 'p_2siSV9', 'Gabriel', 57, date, new Map())).toBe(gabriel)
  expect(resolveRosterPlayer([gabriel], 'unverified', 'Gabriel', 57, date, new Map())).toBeUndefined()
})

test('existing provider identities survive roster updates and conflicting IDs are rejected', () => {
  const player = { id: 1, name: 'Former Player', teams: [{ teamId: 61, from: null, to: new Date('2026-10-01') }] }
  const date = new Date('2026-10-02')
  const links = verifiedProviderLinks([{ sourceId: 'known', playerId: 1 }, { sourceId: 'known', playerId: 1 },
    { sourceId: 'conflict', playerId: 1 }, { sourceId: 'conflict', playerId: 2 }])
  expect(resolveRosterPlayer([player], 'known', 'Former Player', 61, date, links)).toBe(player)
  expect(resolveRosterPlayer([player], 'known', 'Former Player', 57, date, links)).toBe(player)
  expect(resolveRosterPlayer([player], 'known', 'Different Player', 57, date, links)).toBeUndefined()
  expect(resolveRosterPlayer([player], 'conflict', 'Former Player', 61, new Date('2026-09-01'), links)).toBeUndefined()
})

test('the scheduled importer resolves exactly one active Premier League season', async () => {
  const findMany = jest.fn().mockResolvedValueOnce([{ year: 2026 }]).mockResolvedValueOnce([])
  const db = { season: { findMany } }
  await expect(resolvePremierLeagueSeason(db, undefined, true)).resolves.toBe(2026)
  expect(findMany).toHaveBeenCalledWith({ where: { league: { name: 'Premier League' }, isCurrent: true }, select: { year: true } })
  await expect(resolvePremierLeagueSeason(db, undefined, true)).rejects.toThrow('exactly one')
  await expect(resolvePremierLeagueSeason(db, '2025', true)).rejects.toThrow('Choose')
})

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/env', () => ({ env: {
  FOOTBALL_DATA_API_URL: 'https://provider.example', FOOTBALL_DATA_API_KEY: 'fixture',
  API_FOOTBALL_API_URL: 'https://squad.example', API_FOOTBALL_API_KEY: 'fixture',
} }))
jest.mock('@app/database/src/client', () => ({
  __esModule: true,
  default: { $queryRaw: jest.fn(), $executeRaw: jest.fn().mockResolvedValue(1), team: { findUnique: jest.fn(), findMany: jest.fn() }, player: { findMany: jest.fn(), findUnique: jest.fn() }, match: { findMany: jest.fn() } },
}))
jest.mock('@/lib/api-football', () => ({
  ...jest.requireActual('@/lib/api-football'),
  getApiFootballTeamSquad: jest.fn(),
}))

const prisma = require('@app/database/src/client').default
const { getApiFootballTeamSquad } = require('@/lib/api-football')
const { GET } = require('@/app/api/persons/route')
const { GET: photo } = require('@/app/api/persons/[playerId]/photo/route')
const { GET: teamDetails } = require('@/app/api/teams/[teamId]/route')

const team = { id: 57, name: 'Arsenal FC', shortName: 'Arsenal', crest: null }
const officialPlayer = { id: 101, name: 'Martin Ødegaard', position: 'Midfielder' }
const request = (query = '') => new NextRequest('http://localhost/api/persons?teamId=57&limit=50' + query)
const originalFetch = global.fetch

beforeEach(() => {
  global.fetch = jest.fn()
  prisma.team.findUnique.mockResolvedValue(team)
  prisma.team.findMany.mockResolvedValue([team, { id: 65, name: 'Manchester City FC', shortName: 'Man City' }, { id: 61, name: 'Chelsea FC', shortName: 'Chelsea' }])
  prisma.player.findMany.mockResolvedValue([])
  prisma.match.findMany.mockResolvedValue([])
  prisma.$queryRaw.mockResolvedValue([])
  getApiFootballTeamSquad.mockResolvedValue([])
})
afterEach(() => { global.fetch = originalFetch })

test('team 57 serves official player IDs even when the stored roster and API-Football cannot be reconciled', async () => {
  prisma.player.findMany.mockResolvedValue([{ id: 5, name: 'Arsenal Midfielder 1' }])
  getApiFootballTeamSquad.mockResolvedValue([{ id: 1234, name: 'Another player' }])
  global.fetch.mockResolvedValue(Response.json({ ...team, squad: [officialPlayer] }))

  const response = await GET(request())
  expect(response.status).toBe(200)
  expect((await response.json()).players).toEqual([
    expect.objectContaining({ id: 101, name: 'Martin Ødegaard', team }),
  ])
  expect(global.fetch).toHaveBeenCalledTimes(1)
})

test('the team picker includes a verified PitchAPI profile missing from the official squad', async () => {
  const player = { id: 1500000000, name: 'Macauley Zepa', position: 'FORWARD', pitchApiId: 'p_zepa',
    footballDataId: null, teams: [{ rosterCurrent: true, shirtNumber: 35 }] }
  prisma.player.findMany.mockResolvedValue([player])
  global.fetch.mockResolvedValue(Response.json({ ...team, squad: [officialPlayer] }))
  const response = await GET(request('&query=zepa'))
  expect((await response.json()).players).toEqual([expect.objectContaining({ id: player.id, name: player.name, shirtNumber: 35 })])
})

test('searches a competition roster when no local profiles match', async () => {
  const club = { ...team, squad: [{ id: 102, name: 'Declan Rice' }] }
  global.fetch.mockResolvedValue(Response.json({ teams: [club] }))
  const response = await GET(new NextRequest('http://localhost/api/persons?competition=PL&query=rice+declan'))

  expect(response.status).toBe(200)
  expect((await response.json()).players).toEqual([
    expect.objectContaining({ id: 102, team: expect.objectContaining({ id: 57 }) }),
  ])
  expect(global.fetch).toHaveBeenCalledWith('https://provider.example/competitions/PL/teams', expect.any(Object))
  expect(prisma.player.findMany).toHaveBeenCalledWith({
    where: { id: { in: [102] } }, select: { id: true, position: true },
  })
})

test('rejects non-EPL competition and club roster requests', async () => {
  expect((await GET(new NextRequest('http://localhost/api/persons?competition=PD&query=player'))).status).toBe(404)
  expect(global.fetch).not.toHaveBeenCalled()
  prisma.team.findUnique.mockResolvedValue(null)
  global.fetch.mockResolvedValue(Response.json({ id: 86, name: 'Real Madrid', runningCompetitions: [{ code: 'PD' }], squad: [officialPlayer] }))
  expect((await GET(new NextRequest('http://localhost/api/persons?teamId=86'))).status).toBe(404)
})

test.each(['teamId=57', 'competition=PL'].flatMap((scope) => [
  [scope, 'FORWARD', 1, [[103, 'FORWARD']]],
  [scope, 'OUTFIELD', 3, [[102, 'DEFENDER'], [103, 'FORWARD'], [104, 'MIDFIELDER']]],
  [scope, 'GOALKEEPER', 1, [[101, 'GOALKEEPER']]],
]))('player search filters positions before the limit (%s, %s)', async (scope, position, limit, expected) => {
  const squad = [
    { id: 101, name: 'Alex Able', position: 'Goalkeeper' },
    { id: 102, name: 'Alex Bell', position: 'Attacker' },
    { id: 103, name: 'Alex Cole', position: 'Unknown', section: 'Offence' },
    { id: 104, name: 'Alex Duke', position: 'Midfielder' },
    { id: 105, name: 'Alex Earl', position: 'Unknown' },
  ]
  const club = { ...team, squad }
  global.fetch.mockResolvedValue(Response.json({ ...club, teams: [club] }))
  // The stored position also governs the comparison endpoint for this ID.
  prisma.player.findMany.mockImplementation(async (args) =>
    args.where.id ? [{ id: 102, position: 'DEFENDER' }] : [],
  )

  const response = await GET(new NextRequest(`http://localhost/api/persons?query=alex&limit=${limit}&position=${position}&${scope}`))
  expect(response.status).toBe(200)
  expect((await response.json()).players.map(({ id, positionGroup }) => [id, positionGroup])).toEqual(expected)
})

test('an unmatched search term returns an empty result without calling API-Football', async () => {
  global.fetch.mockResolvedValue(Response.json({ ...team, squad: [officialPlayer] }))
  const response = await GET(request('&query=missing'))
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ players: [] })
  expect(getApiFootballTeamSquad).not.toHaveBeenCalled()
})

test('team roster returns the full verified squad and includes alternate-source players with local IDs', async () => {
  const squad = [officialPlayer, ...Array.from({ length: 27 }, (_, index) => ({
    id: 200 + index, name: `Squad Member ${index}`, position: 'Forward',
  }))]
  prisma.player.findMany.mockResolvedValue([{ id: 50, name: 'Bukayo Saka', apiFootballId: 99 }])
  getApiFootballTeamSquad.mockResolvedValue([{ id: 99, name: 'B. Saka', number: 7 }])
  global.fetch.mockImplementation(async () => Response.json({ ...team, squad }))

  const response = await GET(request())
  const { players } = await response.json()
  expect(players).toHaveLength(29)
  expect(players).toContainEqual(expect.objectContaining({ id: 50, name: 'Bukayo Saka', shirtNumber: 7 }))
  const search = await GET(request('&query=odegaard'))
  expect((await search.json()).players).toEqual([expect.objectContaining({ id: officialPlayer.id })])
})

test('a failed provider request falls back to the local roster and skips placeholder players', async () => {
  global.fetch.mockRejectedValue(new Error('network unavailable'))
  getApiFootballTeamSquad.mockRejectedValue(new Error('network unavailable'))
  prisma.player.findMany.mockResolvedValue([officialPlayer, { id: 5, name: 'Arsenal Defender 1' }])
  const response = await GET(request())
  expect(response.status).toBe(200)
  expect((await response.json()).players.map(({ id }) => id)).toEqual([101])
})

test('API-Football enriches the existing identity without replacing its ID', async () => {
  const player = { id: 101, name: 'Bukayo Saka', position: 'Forward' }
  global.fetch.mockResolvedValue(Response.json({ ...team, squad: [player] }))
  getApiFootballTeamSquad.mockResolvedValue([{ id: 999, name: 'B. Saka', number: 7, photo: 'fixture-photo' }])
  const response = await GET(request())
  expect(response.status).toBe(200)
  expect((await response.json()).players[0]).toMatchObject({ id: 101, shirtNumber: 7, photo: 'fixture-photo' })
})

test('a verified photo ID takes precedence over another candidate with the same name', async () => {
  const player = { id: 101, name: 'Bukayo Saka', position: 'Forward' }
  prisma.player.findMany.mockResolvedValue([{ ...player, apiFootballId: 1460 }])
  global.fetch.mockResolvedValue(Response.json({ ...team, squad: [player] }))
  getApiFootballTeamSquad.mockResolvedValue([{ id: 999, name: 'B. Saka', photo: 'https://media.api-sports.io/football/players/999.png' }])
  const response = await GET(request())
  expect((await response.json()).players[0].photo).toBe('https://media.api-sports.io/football/players/1460.png')
})

test('portrait lookup uses the player ID and accepts name matches with a verified birth date', async () => {
  prisma.player.findUnique.mockResolvedValue({ name: 'Example Player', apiFootballId: null, dateOfBirth: new Date('2000-01-02'), teams: [] })
  global.fetch.mockResolvedValue(Response.json({ response: [
    { player: { id: 900, name: 'Example Player', birth: { date: '2002-01-02' } } },
    { player: { id: 600, name: 'E. Player', firstname: 'Example', lastname: 'Player', birth: { date: '2000-01-02' } } },
  ] }))
  const context = { params: Promise.resolve({ playerId: '101' }) }
  const response = await photo(new NextRequest('http://localhost/api/persons/101/photo?name=Another%20Player'), context)
  expect(global.fetch).toHaveBeenCalledWith(expect.objectContaining({ href: 'https://squad.example/players/profiles?search=Player' }), expect.anything())
  expect(response.headers.get('location')).toBe('https://media.api-sports.io/football/players/600.png')
})

test.each([
  [1731, 'Gianluigi Donnarumma', '1999-02-25', 1622],
  [6451, 'Semi Ajayi', '1993-11-09', 2769],
])('uses the verified portrait for player %i without a provider lookup', async (id, name, dateOfBirth, apiFootballId) => {
  prisma.player.findUnique.mockResolvedValue({ name, dateOfBirth: new Date(dateOfBirth), photo: null, apiFootballId: null, teams: [] })
  const response = await photo(new NextRequest(`http://localhost/api/persons/${id}/photo`), {
    params: Promise.resolve({ playerId: String(id) }),
  })
  expect(response.headers.get('location')).toBe(`https://media.api-sports.io/football/players/${apiFootballId}.png`)
  expect(global.fetch).not.toHaveBeenCalled()
})

test('a shared comparison link can recover the portrait by the exact player ID in its club roster', async () => {
  prisma.player.findUnique.mockResolvedValue({ name: 'Example Player', apiFootballId: null, teams: [] })
  global.fetch.mockResolvedValue(Response.json({ ...team, squad: [
    { id: 95, name: 'Example Player', photo: 'https://media.api-sports.io/football/players/95.png' },
    { id: 101, name: 'Example Player', photo: 'https://media.api-sports.io/football/players/101.png' },
  ] }))
  const response = await photo(new NextRequest('http://localhost/api/persons/101/photo?teamId=57'), { params: Promise.resolve({ playerId: '101' }) })
  expect(response.headers.get('location')).toBe('https://media.api-sports.io/football/players/101.png')
})

test('portrait lookup serves a placeholder when more than one identity matches', async () => {
  prisma.player.findUnique.mockResolvedValue({ name: 'Example Player', apiFootballId: null, dateOfBirth: new Date('2000-01-02'), teams: [] })
  global.fetch.mockResolvedValue(Response.json({ response: [900, 600].map((id) => ({
    player: { id, name: 'Example Player', birth: { date: '2000-01-02' } },
  })) }))
  const response = await photo(new NextRequest('http://localhost/api/persons/101/photo'), { params: Promise.resolve({ playerId: '101' }) })
  expect(response.headers.get('location')).toBeNull()
  expect(response.headers.get('content-type')).toBe('image/svg+xml')
})

test('a temporary provider failure with no real fallback retains a 503', async () => {
  global.fetch.mockResolvedValue(new Response(null, { status: 429 }))
  const response = await GET(request())
  expect(response.status).toBe(503)
})

test('restores a missing shirt number from the latest verified lineup for the same club', async () => {
  const player = { id: 101, name: 'Bukayo Saka', position: 'Forward' }
  global.fetch.mockResolvedValue(Response.json({ ...team, squad: [player] }))
  prisma.match.findMany.mockResolvedValue([{
    rawData: { __verifiedMatchCoverage: { lineups: { source: 'highlightly', values: [
      { teamId: 65, players: [{ id: 5, name: 'B. Saka', shirtNumber: 9 }] },
      { teamId: 57, players: [{ id: 9, name: 'B. Saka', shirtNumber: 7 }] },
    ] } } },
  }])
  const response = await GET(request())
  expect((await response.json()).players[0]).toMatchObject({ id: 101, shirtNumber: 7 })
})

test('uses Premier League for squad enrichment and the club-specific shirt number as fallback', async () => {
  const player = { id: 101, name: 'A. Player', position: 'Forward' }
  prisma.player.findMany.mockResolvedValue([{ ...player, shirtNumber: 99, teams: [{ shirtNumber: 17 }] }])
  global.fetch.mockResolvedValue(Response.json({ ...team, squad: [player], runningCompetitions: [{ code: 'CL' }, { code: 'PL' }] }))

  const response = await GET(request('&competition=PL'))
  expect(getApiFootballTeamSquad).toHaveBeenCalledWith(team.name, expect.anything(), 39)
  expect((await response.json()).players[0]).toMatchObject({ id: 101, shirtNumber: 17 })
})

test('resolves the club by name for squad numbers without querying season-restricted endpoints', async () => {
  const { getApiFootballTeamSquad: fetchSquad } = jest.requireActual('@/lib/api-football')
  global.fetch
    .mockResolvedValueOnce(Response.json({ response: [
      { team: { id: 42, name: 'Arsenal', country: 'England' } },
      { team: { id: 4403, name: 'Arsenal', country: 'Guadeloupe' } },
    ] }))
    .mockResolvedValueOnce(Response.json({ response: [
      { team: { id: 42 }, players: [{ id: 1460, name: 'B. Saka', number: 7 }] },
    ] }))

  await expect(fetchSquad('Arsenal FC', undefined, 39)).resolves.toEqual([expect.objectContaining({ number: 7 })])
  expect(String(global.fetch.mock.calls[0][0])).toBe('https://squad.example/teams?search=Arsenal')
  expect(String(global.fetch.mock.calls[1][0])).toBe('https://squad.example/players/squads?team=42')
})

test('uses the matched club venue from the cached team lookup even when its squad is unavailable', async () => {
  const { getApiFootballTeamAndSquad } = jest.requireActual('@/lib/api-football')
  const stadium = { name: 'Emirates Stadium', image: 'https://media.api-sports.io/football/venues/494.png' }
  global.fetch
    .mockResolvedValueOnce(Response.json({ response: [
      { team: { id: 4403, name: 'Arsenal', country: 'Guadeloupe' }, venue: { ...stadium, name: 'Other stadium' } },
      { team: { id: 42, name: 'Arsenal', country: 'England' }, venue: stadium },
    ] }))
    .mockRejectedValueOnce(new Error('Squad feed unavailable'))

  await expect(getApiFootballTeamAndSquad('Arsenal FC', undefined, 39)).resolves.toEqual({ players: null, stadium })
  expect(global.fetch).toHaveBeenCalledTimes(2)
  expect(global.fetch.mock.calls[0][1].next).toEqual({ revalidate: 86400 })
})

test('coach photo and career use the verified person from the matched club', async () => {
  const { getApiFootballTeamAndSquad } = jest.requireActual('@/lib/api-football')
  const photo = 'https://media.api-sports.io/football/coachs/7248.png'
  global.fetch
    .mockResolvedValueOnce(Response.json({ response: [{ team: { id: 42, name: 'Arsenal', country: 'England' } }] }))
    .mockResolvedValueOnce(Response.json({ response: [] }))
    .mockResolvedValueOnce(Response.json({ response: [
      { id: 7248, name: 'Mikel Arteta', birth: { date: '1982-03-26' }, photo, career: [{ team: { name: 'Arsenal' }, start: '2019-12-20' }] },
      { id: 99, name: 'Mikel Arteta', birth: { date: '1972-03-26' } },
    ] }))
  await expect(getApiFootballTeamAndSquad('Arsenal FC', undefined, 39, { name: 'Mikel Arteta', dateOfBirth: '1982-03-26' }))
    .resolves.toMatchObject({ coach: { photo, career: [{ name: 'Arsenal', from: '2019-12-20' }] } })
  expect(String(global.fetch.mock.calls[2][0])).toBe('https://squad.example/coachs?team=42')
})

test('the Arsenal team API supplies the verified coach profile if API-Football returns no team', async () => {
  const coach = { id: 179744, name: 'Mikel Arteta', dateOfBirth: '1982-03-26', nationality: 'Spain' }
  const params = { params: Promise.resolve({ teamId: '57' }) }
  prisma.team.findUnique.mockResolvedValue({ ...team, players: [], seasons: [{ seasonId: 1 }] })
  global.fetch.mockImplementation(async (url) => Response.json(String(url).startsWith('https://provider.example')
    ? { ...team, coach } : { response: [] }))

  const response = await teamDetails(new NextRequest('http://localhost/api/teams/57'), params)
  expect(response.status).toBe(200)
  expect((await response.json()).coach).toMatchObject({
    id: coach.id,
    photo: 'https://media.api-sports.io/football/coachs/7248.png',
    career: [
      { name: 'Arsenal', role: 'head-coach', from: '2019-12-20' },
      { name: 'Manchester City', role: 'assistant-coach', from: '2016-07', to: '2019-12-20' },
    ],
  })

  global.fetch.mockImplementation(async (url) => Response.json(String(url).startsWith('https://provider.example')
    ? { ...team, coach: { ...coach, id: coach.id + 1 } } : { response: [] }))
  const differentCoach = await teamDetails(new NextRequest('http://localhost/api/teams/57'), params)
  expect((await differentCoach.json()).coach.photo).toBeUndefined()
})

test('a historical EPL club keeps its club profile without exposing the current non-EPL squad', async () => {
  prisma.team.findUnique.mockResolvedValue({ ...team, players: [], seasons: [] })
  const response = await teamDetails(new NextRequest('http://localhost/api/teams/57'), { params: Promise.resolve({ teamId: '57' }) })
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ id: team.id, name: team.name, squad: [], coach: null })
  expect(global.fetch).not.toHaveBeenCalled()
})

test('a dated current coaching appointment can replace a stale coach from the primary provider', async () => {
  const coach = { id: 15, name: 'Former Coach', contract: { start: '2024-01-01' } }
  prisma.team.findUnique.mockResolvedValue({ ...team, venue: 'Old stadium', players: [], seasons: [{ seasonId: 1 }] })
  global.fetch
    .mockResolvedValueOnce(Response.json({ ...team, coach, venue: 'Current stadium', website: 'https://club.example', runningCompetitions: [{ code: 'PL' }] }))
    .mockResolvedValueOnce(Response.json({ response: [{ team: { id: 42, name: 'Arsenal', country: 'England' } }] }))
    .mockResolvedValueOnce(Response.json({ response: [] }))
    .mockResolvedValueOnce(Response.json({ response: [
      { id: 715, name: coach.name, team: { id: 42 }, career: [{ team: { id: 42, name: 'Arsenal' }, start: '2024-01-01', end: null }] },
      { id: 716, name: 'New Coach', nationality: 'Spain', team: { id: 42 },
        photo: 'https://media.api-sports.io/football/coachs/716.png',
        career: [{ team: { id: 42, name: 'Arsenal' }, start: '2025-11-01', end: null }] },
      { id: 717, name: 'Future Coach', career: [{ team: { id: 42, name: 'Arsenal' }, start: '2099-01-01', end: null }] },
    ] }))

  const response = await teamDetails(new NextRequest('http://localhost/api/teams/57'), { params: Promise.resolve({ teamId: '57' }) })
  expect(response.status).toBe(200)
  const profile = await response.json()
  expect(profile).toMatchObject({ venue: 'Current stadium', website: 'https://club.example' })
  expect(profile.coach).toMatchObject({
    id: 'api-football-716', name: 'New Coach', nationality: 'Spain',
    photo: 'https://media.api-sports.io/football/coachs/716.png',
  })
})

test('Manchester United uses the verified Pochettino appointment while the primary feed still lists Carrick', async () => {
  const united = { id: 66, name: 'Manchester United FC', shortName: 'Man United', crest: null }
  const oldCoach = { id: 19, name: 'Michael Carrick', photo: 'old-coach.png' }
  prisma.team.findUnique.mockResolvedValue({ ...united, players: [], seasons: [{ seasonId: 1 }] })
  global.fetch.mockImplementation(async (url) => Response.json(String(url).startsWith('https://provider.example')
    ? { ...united, coach: oldCoach } : { response: [] }))
  const params = { params: Promise.resolve({ teamId: '66' }) }

  const response = await teamDetails(new NextRequest('http://localhost/api/teams/66'), params)
  const { coach } = await response.json()
  expect(coach).toMatchObject({
    name: 'Mauricio Pochettino', nationality: 'Argentina',
    career: [{ name: 'Manchester United', from: '2026-11-18', role: 'head-coach' }],
  })
  expect(coach.photo).toBeUndefined()
  expect(coach.id).not.toBe(oldCoach.id)
})

test('a later verified appointment supersedes the dated Manchester United correction', () => {
  const { completeCoachProfile } = require('@/lib/coach-profile')
  const carrick = { id: 19, name: 'Michael Carrick' }
  const stale = { id: 'api-football-19', name: 'Michael Carrick', currentSince: '2026-01-13' }
  const later = { id: 'api-football-20', name: 'New Coach', currentSince: '2026-12-18' }
  expect(completeCoachProfile(66, carrick, stale).name).toBe('Mauricio Pochettino')
  expect(completeCoachProfile(66, carrick, later).name).toBe('New Coach')
  const pochettino = { id: 'api-football-21', name: 'Mauricio Pochettino', career: [{ name: 'Chelsea', from: '2023-07-01', to: '2024-05-21' }] }
  expect(completeCoachProfile(66, carrick, pochettino).career).toEqual([
    expect.objectContaining({ name: 'Manchester United', from: '2026-11-18' }),
    pochettino.career[0],
  ])
})

test('the last verified coaching appointment and club info survive an outdated primary response', async () => {
  const latest = { id: 'api-football-716', name: 'New Coach', contract: { start: '2026-11-01' } }
  prisma.team.findUnique.mockResolvedValue({ ...team, players: [], seasons: [{ seasonId: 1 }], coachProfile: latest,
    profileSnapshot: { address: 'Club address', website: 'https://club.example' } })
  global.fetch.mockImplementation(async (url) => Response.json(String(url).startsWith('https://provider.example')
    ? { ...team, coach: { id: 12, name: 'Old Coach', contract: { start: '2024-01-01' } } }
    : { response: [] }))
  const response = await teamDetails(new NextRequest('http://localhost/api/teams/57'), { params: Promise.resolve({ teamId: '57' }) })
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ coach: latest, address: 'Club address', website: 'https://club.example' })
})
