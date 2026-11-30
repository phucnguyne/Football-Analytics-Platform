const mockFrom = jest.fn()
const mockRpc = jest.fn()
jest.mock('npm:@supabase/supabase-js@2', () => ({
  createClient: () => ({ from: mockFrom, rpc: mockRpc }),
}), { virtual: true })

let handler
const oldDeno = global.Deno
const originalFetch = global.fetch

beforeAll(() => {
  const settings = {
    SUPABASE_URL: 'https://db.example.test',
    SUPABASE_SERVICE_ROLE_KEY: 'test-db-role',
    FOOTBALL_DATA_API_KEY: 'test-provider-key',
    SYNC_FUNCTION_SECRET: 'test-sync-secret',
  }
  global.Deno = { env: { get: (key) => settings[key] }, serve: (callback) => { handler = callback } }
  require('../../../supabase/functions/sync-live/index.ts')
})

afterEach(() => {
  jest.useRealTimers()
  global.fetch = originalFetch
})

afterAll(() => { global.Deno = oldDeno })

function syncRequest() {
  return new Request('https://example.test/sync-live', {
    method: 'POST', headers: { 'x-sync-secret': 'test-sync-secret' },
  })
}

function candidates(rows) {
  mockFrom.mockReturnValue({
    select: jest.fn().mockReturnThis(),
    in: jest.fn().mockReturnThis(),
    gte: jest.fn().mockReturnThis(),
    lte: jest.fn().mockResolvedValue({ data: rows, error: null }),
  })
}

test('idle live writer does not spend a provider request', async () => {
  candidates([])
  global.fetch = jest.fn()
  mockRpc.mockResolvedValue({ data: { processed: 0, changed: 0 }, error: null })
  const response = await handler(syncRequest())
  expect(await response.json()).toMatchObject({ ok: true, providerRequests: 0, processed: 0 })
  expect(global.fetch).not.toHaveBeenCalled()
  expect(mockRpc).toHaveBeenCalledWith('apply_live_match_updates', {
    updates: [], provider_poll_at: expect.any(String),
  })
})

test('live writer groups relevant IDs across midnight and persists the verified provider result once', async () => {
  jest.useFakeTimers().setSystemTime(new Date('2026-11-29T00:10:00Z'))
  candidates([
    { id: 1, status: 'IN_PLAY', utcDate: '2026-11-28T23:30:00Z' },
    { id: 2, status: 'TIMED', utcDate: '2026-11-29T00:12:00Z' },
    { id: 3, status: 'FINISHED', utcDate: '2026-11-28T23:00:00Z', lastUpdated: '2026-11-28T23:50:00Z' },
    { id: 4, status: 'FINISHED', utcDate: '2026-11-28T22:00:00Z', lastUpdated: '2026-11-29T00:07:00Z' },
  ])
  global.fetch = jest.fn().mockResolvedValue(Response.json({ matches: [
    { id: 1, status: 'IN_PLAY', minute: 40, lastUpdated: '2026-11-29T00:09:59Z', score: { fullTime: { home: 2, away: 1 } } },
    { id: 3, status: 'FINISHED', score: { fullTime: { home: 1, away: 0 } } },
  ] }))
  mockRpc.mockResolvedValue({ data: { processed: 1, changed: 1 }, error: null })

  const response = await handler(syncRequest())
  expect(await response.json()).toMatchObject({ ok: true, providerRequests: 1, processed: 1 })
  expect(global.fetch).toHaveBeenCalledTimes(1)
  expect(global.fetch.mock.calls[0][0].searchParams.get('ids')).toBe('1,2,4')
  expect(mockRpc).toHaveBeenCalledWith('apply_live_match_updates', {
    updates: [expect.objectContaining({ match_id: 1, home_goals: 2, away_goals: 1,
      provider_updated_at: '2026-11-29T00:09:59.000Z', fetched_at: '2026-11-29T00:10:00.000Z' })],
    provider_poll_at: null,
  })
})
