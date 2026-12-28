const { NextRequest } = require('next/server')
const { proxy } = require('@/proxy')
const { isSupabasePublicKey } = require('@/lib/supabase-public-key')

jest.mock('@/lib/auth', () => ({ getCurrentSession: jest.fn(), getUserId: jest.fn() }))
jest.mock('@/lib/admin-mfa', () => ({ hasAdminMfa: jest.fn() }))
jest.mock('@/lib/request-budget', () => ({ reservePublicRead: jest.fn(), reserveProviderRequest: jest.fn() }))
jest.mock('@/lib/auth-session', () => ({ canOpenAdmin: jest.fn() }))

jest.mock('@/services/season-prediction.service', () => ({
  getSeasonPrediction: jest.fn(),
}))
jest.mock('next/cache', () => ({ unstable_cache: (handler) => handler }))
jest.mock('@app/database/src/client', () => ({
  __esModule: true,
  default: { match: { count: jest.fn() }, player: { count: jest.fn() }, league: { count: jest.fn() } },
}))

const { getCurrentSession, getUserId } = require('@/lib/auth')
const { hasAdminMfa } = require('@/lib/admin-mfa')
const { reservePublicRead, reserveProviderRequest } = require('@/lib/request-budget')
const { fetchProvider } = require('@/lib/provider-timing')
const { canOpenAdmin } = require('@/lib/auth-session')
const { getSeasonPrediction } = require('@/services/season-prediction.service')
const prisma = require('@app/database/src/client').default
const forecast = require('@/app/api/predictions/season/route')
const stats = require('@/app/api/platform-stats/route')

const origin = 'https://app.example'
function request(path, init) {
  return new NextRequest(origin + path, init)
}

beforeEach(() => { process.env.NEXTAUTH_URL = origin })
afterAll(() => { delete process.env.NEXTAUTH_URL })

test('web proxy accepts a same-origin protected write without opening CORS', async () => {
  const response = await proxy(request('/api/favorites/1', { method: 'PUT', headers: { origin } }))
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  expect(response.headers.has('access-control-allow-origin')).toBe(false)
})

test.each([
  { host: 'https://other.example', method: 'PUT' },
  { host: 'null', method: 'POST' },
  { host: 'https://other.example', method: 'OPTIONS' },
  { host: undefined, method: 'PUT' },
])('web proxy rejects cross-origin or originless browser writes and preflights %j', async ({ host, method }) => {
  const response = await proxy(request('/api/favorites/1', { method, headers: host ? { origin: host } : {} }))
  expect(response.status).toBe(403)
  expect(response.headers.get('cache-control')).toBe('no-store')
})

test('public reads and service calls reach their respective handlers without a browser origin', async () => {
  expect((await proxy(request('/api/matches'))).status).toBe(200)
  expect((await proxy(request('/api/internal/push', { method: 'POST' }))).status).toBe(200)
  expect(canOpenAdmin).not.toHaveBeenCalled()
})

test('HTML navigation gets a fresh CSP nonce for every request', async () => {
  const csp = async () => (await proxy(request('/login'))).headers.get('content-security-policy')
  const first = await csp()
  expect(first).toContain("frame-ancestors 'none'")
  expect(first).toMatch(/'nonce-[a-zA-Z0-9+/]+'/)
  expect(await csp()).not.toBe(first)
})

test('Hugging Face sends the token only to the Hub even through multiple storage redirects', async () => {
  const { fetchHuggingFaceDataset } = require('@app/database/src/hugging-face-download')
  const original = global.fetch
  global.fetch = jest.fn()
    .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'https://cas-bridge.xethub.hf.co/object' } }))
    .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'https://huggingface.co/api/resolve-cache/datasets/object' } }))
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'https://huggingface.co.bad.example/file' } }))
  try {
    const url = 'https://huggingface.co/datasets/club/archive/resolve/main/data.json'
    expect((await fetchHuggingFaceDataset(url, 'test-token')).status).toBe(200)
    expect(global.fetch.mock.calls.map(([, options]) => [options.redirect, options.headers.get('Authorization')]))
      .toEqual([['manual', 'Bearer test-token'], ['manual', null], ['manual', null]])
    await expect(fetchHuggingFaceDataset(url, 'test-token')).rejects.toThrow('Unexpected Hugging Face download origin')
    await expect(fetchHuggingFaceDataset('https://huggingface.co@elsewhere.example/datasets/data', 'test-token'))
      .rejects.toThrow('Invalid Hugging Face dataset URL')
    expect(global.fetch).toHaveBeenCalledTimes(4)
  } finally {
    global.fetch = original
  }
})

test('player photos and public website links reject unsafe origins and retain supported sources', () => {
  const { playerPhotoSource } = require('@/lib/player-photo')
  const { publicWebsiteUrl } = require('@app/database/src/football-data-payload')
  for (const url of ['javascript:alert(1)', '//media.api-sports.io/a.png', 'https://media.api-sports.io.evil.example/a.png',
    'https://user@media.api-sports.io/a.png', 'https://media.api-sports.io:8443/a.png', 'https://127.0.0.1/a.png']) {
    expect(playerPhotoSource(url)).toBeUndefined()
  }
  expect(playerPhotoSource('https://cdn.pitchapi.dev/images/players/10.png')).toBe('https://cdn.pitchapi.dev/images/players/10.png')
  expect(playerPhotoSource('/images/local.png')).toBe('/images/local.png')
  for (const url of ['javascript:alert(1)', 'https://127.0.0.1/', 'http://host.internal/', 'https://user@club.example/']) {
    expect(publicWebsiteUrl(url)).toBeNull()
  }
  expect(publicWebsiteUrl('https://club.example')).toBe('https://club.example')
})

test('admin navigations conceal the page before rendering, and admin writes require the same origin', async () => {
  canOpenAdmin.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  const path = '/admin?view=users'
  const denied = await proxy(request(path))
  expect(denied.status).toBe(404)
  expect(denied.headers.get('location')).toBeNull()
  expect(denied.headers.get('x-middleware-rewrite')).toBe(origin + '/404')
  const allowed = await proxy(request(path))
  expect(allowed.status).toBe(200)
  expect(allowed.headers.get('x-middleware-rewrite')).toBeNull()
  for (const response of [denied, allowed, await proxy(request('/api/admin?view=users'))]) {
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  }
  const api = '/api/admin/users/example'
  expect((await proxy(request(api, { method: 'PATCH', headers: { origin } }))).status).toBe(200)
  expect((await proxy(request(api, { method: 'PATCH', headers: { origin: 'https://other.example' } }))).status).toBe(403)
})

test('forecast requires a session before provider calls and returns private responses', async () => {
  getUserId.mockResolvedValueOnce(null).mockResolvedValueOnce('u1')
  expect((await forecast.GET()).status).toBe(401)
  expect(getSeasonPrediction).not.toHaveBeenCalled()
  getSeasonPrediction.mockResolvedValue({ data: { season: 2026 } })
  const response = await forecast.GET()
  expect(await response.json()).toEqual({ season: 2026 })
  expect(response.headers.get('cache-control')).toBe('private, no-store')
})

test('operational stats require the currently assigned ADMIN role', async () => {
  getCurrentSession.mockResolvedValueOnce(null).mockResolvedValueOnce({ user: { role: 'USER' } })
    .mockResolvedValue({ sessionId: 's1', user: { id: 'admin', role: 'ADMIN' } })
  hasAdminMfa.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  expect((await stats.GET()).status).toBe(401)
  expect((await stats.GET()).status).toBe(403)
  expect((await stats.GET()).status).toBe(403)
  expect(prisma.match.count).not.toHaveBeenCalled()
  prisma.match.count.mockResolvedValue(0)
  prisma.player.count.mockResolvedValue(0)
  prisma.league.count.mockResolvedValue(0)
  const response = await stats.GET()
  expect(prisma.match.count).toHaveBeenCalledTimes(2)
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ matchCount: 0, playerCount: 0, finishedCount: 0, leagueCount: 0 })
  expect(response.headers.get('cache-control')).toBe('private, no-store')
})

test('operational stats report service failure when the database cannot be read', async () => {
  getCurrentSession.mockRejectedValueOnce(new Error('session lookup failed')).mockResolvedValueOnce({ sessionId: 's1', user: { id: 'admin', role: 'ADMIN' } })
  hasAdminMfa.mockResolvedValueOnce(true)
  prisma.match.count.mockRejectedValueOnce(new Error('query failed'))
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await stats.GET()
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'Platform totals are unavailable' })
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  }
})

test('Supabase public key validation rejects secret and service role keys', () => {
  const legacy = (role) => 'header.' + Buffer.from(JSON.stringify({ role })).toString('base64url') + '.signature'
  expect(isSupabasePublicKey(legacy('anon'))).toBe(true)
  expect(isSupabasePublicKey('sb_publishable_example')).toBe(true)
  expect(isSupabasePublicKey(legacy('service_role'))).toBe(false)
  expect(isSupabasePublicKey('sb_secret_example')).toBe(false)
})


test('public quota rejects expensive reads without limiting the live feed', async () => {
  reservePublicRead.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    .mockResolvedValueOnce(false).mockResolvedValueOnce(false).mockResolvedValueOnce(false)
  const blocked = await proxy(request('/api/search?query=Arsenal'))
  expect(blocked.status).toBe(429)
  expect(blocked.headers.get('retry-after')).toBe('60')
  expect(blocked.headers.get('cache-control')).toBe('no-store')
  expect((await proxy(request('/api/teams/57'))).status).toBe(200)
  for (const path of ['/api/matches/100', '/api/matches/100/shots', '/api/matches/100/tactics']) {
    expect((await proxy(request(path))).status).toBe(429)
  }
  expect((await proxy(request('/api/matches?status=IN_PLAY'))).status).toBe(200)
  expect((await proxy(request('/api/matches/100/provider-events'))).status).toBe(200)
  expect(reservePublicRead).toHaveBeenCalledTimes(5)
})

test('an exhausted provider budget blocks network calls and allowed calls have a timeout and reject redirects', async () => {
  reserveProviderRequest.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  const url = 'https://provider.example/teams/57'
  const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response('{}'))
  try {
    expect((await fetchProvider(url, { headers: { 'X-Auth-Token': 'test' } })).status).toBe(429)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect((await fetchProvider(url, { headers: { 'X-Auth-Token': 'test' } })).status).toBe(200)
    expect(fetchSpy).toHaveBeenCalledWith(url, expect.objectContaining({ redirect: 'error', signal: expect.any(AbortSignal) }))
  } finally { fetchSpy.mockRestore() }
})
