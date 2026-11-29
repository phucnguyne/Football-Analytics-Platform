const { NextRequest } = require('next/server')

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/env', () => ({ env: {
  FOOTBALL_DATA_API_URL: 'https://provider.example', FOOTBALL_DATA_API_KEY: 'fixture',
  API_FOOTBALL_API_URL: 'https://squad.example', API_FOOTBALL_API_KEY: 'fixture',
} }))
jest.mock('@app/database/src/client', () => ({
  __esModule: true,
  default: { team: { findUnique: jest.fn() }, player: { findMany: jest.fn() }, match: { findMany: jest.fn() } },
}))
jest.mock('@/lib/api-football', () => ({
  ...jest.requireActual('@/lib/api-football'),
  getApiFootballTeamSquad: jest.fn(),
}))

const prisma = require('@app/database/src/client').default
const { getApiFootballTeamSquad } = require('@/lib/api-football')
const { GET } = require('@/app/api/persons/route')

const team = { id: 57, name: 'Arsenal FC', shortName: 'Arsenal', crest: null }
const officialPlayer = { id: 101, name: 'Martin Ødegaard', position: 'Midfielder' }
const request = (query = '') => new NextRequest('http://localhost/api/persons?teamId=57&limit=50' + query)
const originalFetch = global.fetch

beforeEach(() => {
  global.fetch = jest.fn()
  prisma.team.findUnique.mockResolvedValue(team)
  prisma.player.findMany.mockResolvedValue([])
  prisma.match.findMany.mockResolvedValue([])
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

test('an unmatched search term returns an empty result without calling API-Football', async () => {
  global.fetch.mockResolvedValue(Response.json({ ...team, squad: [officialPlayer] }))
  const response = await GET(request('&query=missing'))
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ players: [] })
  expect(getApiFootballTeamSquad).not.toHaveBeenCalled()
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

test('uses the domestic league for squad enrichment and the club-specific shirt number as fallback', async () => {
  const player = { id: 101, name: 'A. Player', position: 'Forward' }
  prisma.player.findMany.mockResolvedValue([{ ...player, shirtNumber: 99, teams: [{ shirtNumber: 17 }] }])
  global.fetch.mockResolvedValue(Response.json({ ...team, squad: [player], runningCompetitions: [{ code: 'CL' }, { code: 'PD' }] }))

  const response = await GET(request('&competition=CL'))
  expect(getApiFootballTeamSquad).toHaveBeenCalledWith(team.name, expect.anything(), 140)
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
