/** @jest-environment jsdom */

jest.mock('@/lib/supabase-browser', () => ({
  supabase: {
    channel: () => ({
      on() { return this },
      subscribe(callback) { callback('SUBSCRIBED') },
    }),
    removeChannel: jest.fn(),
  },
}))

jest.mock('react-hot-toast', () => ({ toast: Object.assign(jest.fn(), { success: jest.fn() }) }))

const { useLiveStore } = require('@/store/useLiveStore')

const originalFetch = global.fetch

function snapshot(homeGoals) {
  return {
    ok: true,
    json: async () => ({
      providerCheckedAt: new Date().toISOString(),
      matches: [{
        id: 1,
        status: 'IN_PLAY',
        homeTeam: { id: 1, name: 'Home' },
        awayTeam: { id: 2, name: 'Away' },
        score: { fullTime: { home: homeGoals, away: 0 } },
      }],
    }),
  }
}

beforeEach(() => {
  jest.useFakeTimers()
  jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
})

afterEach(() => {
  useLiveStore.getState().disconnect()
  jest.restoreAllMocks()
  jest.useRealTimers()
  global.fetch = originalFetch
})

test('refreshes the live snapshot every five seconds even with realtime connected', async () => {
  global.fetch = jest.fn()
    .mockResolvedValueOnce(snapshot(0))
    .mockResolvedValueOnce(snapshot(0))
    .mockResolvedValue(snapshot(1))

  await useLiveStore.getState().connect()
  expect(useLiveStore.getState().isConnected).toBe(true)

  await jest.advanceTimersByTimeAsync(4_999)
  expect(global.fetch).toHaveBeenCalledTimes(2)
  expect(useLiveStore.getState().liveMatches[1].homeGoals).toBe(0)

  await jest.advanceTimersByTimeAsync(1)
  expect(global.fetch).toHaveBeenCalledTimes(3)
  expect(global.fetch).toHaveBeenLastCalledWith(
    '/api/matches?status=IN_PLAY,PAUSED&recentResults=true',
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  )
  expect(useLiveStore.getState().liveMatches[1].homeGoals).toBe(1)

  jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  await jest.advanceTimersByTimeAsync(5_000)
  expect(global.fetch).toHaveBeenCalledTimes(3)
})

test('keeps the last score through a timed-out request and resumes reading the database', async () => {
  global.fetch = jest.fn()
    .mockResolvedValueOnce(snapshot(1))
    .mockResolvedValueOnce(snapshot(1))
    .mockImplementationOnce((_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    }))
    .mockResolvedValue(snapshot(2))

  await useLiveStore.getState().connect()
  await jest.advanceTimersByTimeAsync(1_200)
  const lastCheck = useLiveStore.getState().checkedAt

  await jest.advanceTimersByTimeAsync(13_801)
  expect(global.fetch).toHaveBeenCalledTimes(3)
  expect(useLiveStore.getState()).toMatchObject({
    refreshFailed: true,
    checkedAt: lastCheck,
    liveMatches: { 1: { homeGoals: 1 } },
  })

  await jest.advanceTimersByTimeAsync(5_000)
  expect(useLiveStore.getState()).toMatchObject({
    refreshFailed: false,
    liveMatches: { 1: { homeGoals: 2 } },
  })
  expect(useLiveStore.getState().checkedAt).toBeGreaterThan(lastCheck)
})
