const { registerPitchIdentity } = require('../../../packages/database/scripts/pitch-api-player-identity')

const fixture = {
  id: 123, status: 'FINISHED', utcDate: new Date('2026-12-31T12:00:00Z'),
  homeTeam: { id: 1 }, awayTeam: { id: 2 }, score: { homeTeamGoals: 1, awayTeamGoals: 0 },
}
const player = { id: 3, name: 'Example Player', pitchApiId: 'p_123', footballDataId: 42 }
const register = db => registerPitchIdentity(db, fixture, 1, { player }, true)
const expired = () => Object.assign(new Error(
  'Transaction already closed: A query cannot be executed on an expired transaction.',
), { code: 'P2028' })

beforeEach(() => {
  jest.useFakeTimers()
  jest.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

test('an expired identity lookup retries with a new lock and a fresh fixture check', async () => {
  const tx = {
    $queryRaw: jest.fn(),
    match: { findUnique: jest.fn().mockResolvedValue(fixture) },
    player: {
      findMany: jest.fn().mockResolvedValue([player]),
      findUniqueOrThrow: jest.fn().mockRejectedValueOnce(expired()).mockResolvedValue(player),
    },
  }
  const db = { $transaction: jest.fn(run => run(tx)) }
  const result = register(db)
  await jest.advanceTimersByTimeAsync(249)
  expect(db.$transaction).toHaveBeenCalledTimes(1)
  await jest.advanceTimersByTimeAsync(1)
  await expect(result).resolves.toBe(player)
  expect(db.$transaction.mock.calls.map(([, options]) => options.timeout)).toEqual([20_000, 20_000])
  expect(tx.$queryRaw).toHaveBeenCalledTimes(2)
  expect(tx.match.findUnique).toHaveBeenCalledTimes(2)
  expect(tx.player.findMany).toHaveBeenCalledTimes(2)
})

test('repeated expiry stops after two retries and surfaces the last error', async () => {
  const last = expired()
  const db = { $transaction: jest.fn().mockRejectedValueOnce(expired()).mockRejectedValueOnce(expired()).mockRejectedValue(last) }
  const result = expect(register(db)).rejects.toBe(last)
  await jest.advanceTimersByTimeAsync(749)
  expect(db.$transaction).toHaveBeenCalledTimes(2)
  await jest.advanceTimersByTimeAsync(1)
  await result
  expect(db.$transaction).toHaveBeenCalledTimes(3)
})

test.each([
  ['P2028', 'Transaction already closed: transaction has been committed.'],
  ['P2002', 'Unique constraint failed'],
  ['P2024', 'Connection pool timeout'],
])('does not retry %s when the transaction has not expired', async (code, message) => {
  const error = Object.assign(new Error(message), { code })
  const db = { $transaction: jest.fn().mockRejectedValue(error) }
  await expect(register(db)).rejects.toBe(error)
  expect(db.$transaction).toHaveBeenCalledTimes(1)
})
