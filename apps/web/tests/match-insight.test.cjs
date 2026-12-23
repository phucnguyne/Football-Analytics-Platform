const { NextRequest } = require('next/server')

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/auth', () => ({ getUserId: jest.fn() }))
jest.mock('@app/database/src/client', () => ({
  __esModule: true,
  default: {
    match: { findUnique: jest.fn() },
    matchInsight: { findUnique: jest.fn(), upsert: jest.fn(), updateMany: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  },
}))

const { getUserId } = require('@/lib/auth')
const prisma = require('@app/database/src/client').default
const { getInsightSnapshot } = require('@/services/match-insight.service')
const insight = require('@/app/api/matches/[id]/insights/route')
const { MATCH_COVERAGE_KEY } = require('@app/database/src/match-coverage')

const match = {
  id: 42, status: 'FINISHED', utcDate: new Date('2026-12-05T14:00:00Z'),
  homeTeam: { id: 1, name: 'Home FC' }, awayTeam: { id: 2, name: 'Away FC' },
  league: { name: 'Premier League' },
  score: { homeTeamGoals: 2, awayTeamGoals: 0 },
  statistics: [],
}

test('post-match insights use verified snapshot stats and regenerate after a correction', async () => {
  const env = jest.replaceProperty(process, 'env', {
    ...process.env, MATCH_INSIGHTS_MODEL: 'test-model', MATCH_INSIGHTS_HF_TOKEN: 'test-token',
  })
  const model = jest.spyOn(global, 'fetch')
    .mockRejectedValue(new Error('Unexpected model request'))
    .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'First review' } }] }))
    .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'Updated review' } }] }))
  const context = { params: Promise.resolve({ id: String(match.id) }) }
  const request = (method = 'GET') => new NextRequest('https://example.test/api/matches/42/insights?locale=vi', { method })
  const snapshot = {
    statistics: { source: 'highlightly', values: {
      shots: { home: 12, away: 5 },
      shotsOnTarget: { home: 4, away: 0 },
      corners: { home: 3, away: null },
    } },
  }
  const fixture = { ...match, rawData: { [MATCH_COVERAGE_KEY]: snapshot } }
  let saved = null
  getUserId.mockResolvedValue('viewer')
  prisma.match.findUnique.mockImplementation(async () => fixture)
  prisma.matchInsight.findUnique.mockImplementation(async () => saved)
  prisma.$transaction.mockImplementation(async run => run(prisma))
  prisma.$queryRaw.mockResolvedValue([{ attempts: 1 }])
  prisma.matchInsight.upsert.mockImplementation(async ({ update }) => { saved = update })
  prisma.matchInsight.updateMany.mockImplementation(async ({ where, data }) => {
    if (saved?.fingerprint !== where.fingerprint) return { count: 0 }
    saved = { ...saved, ...data }
    return { count: 1 }
  })
  const modelFacts = (call) => JSON.parse(JSON.parse(model.mock.calls[call][1].body).messages[1].content)

  try {
    expect(await (await insight.POST(request('POST'), context)).json()).toMatchObject({ state: 'ready', text: 'First review' })
    expect(prisma.match.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({ rawData: true }),
    }))
    expect(modelFacts(0).statistics).toEqual(snapshot.statistics.values)
    const firstFingerprint = saved.fingerprint

    snapshot.highlightlyCheckedAt = '2026-12-06T08:00:00Z'
    expect(await (await insight.GET(request(), context)).json()).toMatchObject({ state: 'ready', text: 'First review' })
    expect(model).toHaveBeenCalledTimes(1)

    snapshot.statistics.values.shots.home = 13
    expect(await (await insight.GET(request(), context)).json()).toEqual({ state: 'missing' })
    expect(await (await insight.POST(request('POST'), context)).json()).toMatchObject({ state: 'ready', text: 'Updated review' })
    expect(model).toHaveBeenCalledTimes(2)
    expect(modelFacts(1).statistics).toEqual(snapshot.statistics.values)
    expect(saved.fingerprint).not.toBe(firstFingerprint)
    expect(await (await insight.GET(request(), context)).json()).toMatchObject({ state: 'ready', text: 'Updated review' })
  } finally {
    model.mockRestore()
    env.restore()
  }
})

test('insights preserve stored statistics when the verified snapshot has no values', async () => {
  const statistics = [{ team: 'HOME', shots: 8, shotsOnTarget: 2, possession: null }]
  prisma.match.findUnique.mockResolvedValueOnce({
    ...match, statistics, rawData: { [MATCH_COVERAGE_KEY]: {
      statistics: { source: 'highlightly', values: { shots: { home: null, away: null } } },
    } },
  })
  await expect(getInsightSnapshot(match.id)).resolves.toMatchObject({ kind: 'review', facts: { statistics } })
})

test('a disabled inference provider still returns a correctly labelled verified match summary', async () => {
  const env = jest.replaceProperty(process, 'env', { ...process.env, MATCH_INSIGHTS_MODEL: '', MATCH_INSIGHTS_HF_TOKEN: '' })
  prisma.match.findUnique.mockResolvedValueOnce({ ...match, rawData: { [MATCH_COVERAGE_KEY]: {
    statistics: { source: 'highlightly', values: { shots: { home: 12, away: 5 }, shotsOnTarget: { home: 3, away: 0 } } },
  } } })
  prisma.matchInsight.findUnique.mockResolvedValueOnce(null)
  try {
    const response = await insight.GET(new NextRequest('https://example.test/api/matches/42/insights?locale=en'), { params: Promise.resolve({ id: '42' }) })
    expect(await response.json()).toMatchObject({ state: 'ready', kind: 'review', source: 'verified-statistics', model: null, text: expect.stringContaining('Shots on target: 3–0') })
  } finally { env.restore() }
})
