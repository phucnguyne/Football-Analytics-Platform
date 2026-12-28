const { toCsv } = require('@/lib/data-export')
const { dataSourceFor } = require('@/lib/data-source')
const { escapeSearchTerm, searchPlayerNames, splitFixtureQuery } = require('@/lib/search')
const { computeMatchProbabilities, poisson } = require('@/lib/poisson')
const { parseSeasonIdentifier } = require('@/lib/competition-seasons')
const { getTeam, getTeams } = require('@/lib/api')
const { getMatchdays, getUpcomingFixtures } = require('@/lib/match-schedule')
const { endpointSchema, subscriptionSchema } = require('@/lib/push-subscription')
const { isGoalkeeper, normalizeRadarMetric, playerMetricValue, playerRadarMetrics, playerTableMetrics } = require('@/lib/player-metrics')

test('only goalkeepers have a separate radar and table metric set', () => {
  const outfield = ['DEFENDER', 'Central Midfield', 'FORWARD'].map(isGoalkeeper)
  expect(outfield).toEqual([false, false, false])
  expect(isGoalkeeper('Goalkeeper')).toBe(true)
  expect(isGoalkeeper('GK')).toBe(true)
  expect(playerRadarMetrics(true)).toContain('savesPer90')
  expect(playerTableMetrics(true)).not.toContain('shotsPer90')
  expect(playerRadarMetrics(false)).toContain('shotsPer90')
  expect(playerTableMetrics(false)).not.toContain('savePercentage')
  expect(normalizeRadarMetric('goalsConcededPer90', 0.5)).toBeGreaterThan(normalizeRadarMetric('goalsConcededPer90', 2))
  expect(playerMetricValue({ saves: 0 }, 'saves')).toBe(0)
  expect(playerMetricValue({}, 'saves')).toBeNull()
})

test('quotes CSV text, preserves signed numbers, and neutralizes formulas', () => {
  expect(toCsv(['Đội', 'Điểm'], [['Arsenal, "FC"', -3], ['  =2+2', null]]))
    .toBe('"Đội","Điểm"\r\n"Arsenal, ""FC""","-3"\r\n"\'  =2+2",""')
})

test.each([
  [[], 'unavailable'],
  [['REAL', undefined], 'unavailable'],
  [['REAL'], 'real'],
  [['GENERATED', 'GENERATED'], 'generated'],
  [['REAL', 'GENERATED'], 'mixed'],
])('classifies source inputs %j as %s', (sources, expected) => {
  expect(dataSourceFor(sources)).toBe(expected)
})

test('uses literal substring searches and parses two-team queries', () => {
  expect(escapeSearchTerm('50%_\\')).toBe('50\\%\\_\\\\')
  expect(splitFixtureQuery('Manchester City VS. Liverpool')).toEqual(['Manchester City', 'Liverpool'])
  expect(splitFixtureQuery('Paris Saint-Germain')).toBeNull()
})

test('player name search folds marks and punctuation, accepts reversed names, and ranks exact matches first', () => {
  const players = ['Martin Ødegaard', 'Bukayo Saka', 'Matt O’Riley', 'Trent Alexander-Arnold', 'Adrien Saka', 'Saka']
    .map((name) => ({ name }))
  expect(searchPlayerNames(players, 'odegaard')).toEqual([{ name: 'Martin Ødegaard' }])
  expect(searchPlayerNames(players, 'saka buk')).toEqual([{ name: 'Bukayo Saka' }])
  expect(searchPlayerNames(players, 'oriley')).toEqual([{ name: 'Matt O’Riley' }])
  expect(searchPlayerNames(players, 'alexander arnold')).toEqual([{ name: 'Trent Alexander-Arnold' }])
  expect(searchPlayerNames(players, 'saka')[0]).toEqual({ name: 'Saka' })
  expect(searchPlayerNames(players, '...')).toEqual([])
})

test('builds symmetric Poisson outcomes for equal-scoring teams', () => {
  expect(poisson(0, 0)).toBe(1)
  const prediction = computeMatchProbabilities(1.5, 1.5)
  expect(prediction.homeWin).toBeCloseTo(prediction.awayWin)
  expect(prediction.homeWin + prediction.draw + prediction.awayWin).toBeCloseTo(100, 0)
})

test('season identifiers only accept positive decimal integers', () => {
  expect(parseSeasonIdentifier('invalid')).toBeUndefined()
  expect(parseSeasonIdentifier('17')).toBe(17)
  expect(parseSeasonIdentifier('2025')).toBe(2025)
  expect(parseSeasonIdentifier('2e3')).toBeUndefined()
  expect(parseSeasonIdentifier('2147483648')).toBeUndefined()
})

test('team profiles and the team directory show the same current home venues as the club theme', async () => {
  const brentford = { id: 402, name: 'Brentford FC', venue: 'Griffin Park' }
  const everton = { id: 62, name: 'Everton FC', venue: 'Goodison Park' }
  const otherClub = { id: 90001, name: 'Other FC', venue: 'Provider Stadium' }
  const fetch = jest.spyOn(global, 'fetch')
    .mockResolvedValueOnce(Response.json({ teams: [brentford, everton, otherClub] }))
    .mockResolvedValueOnce(Response.json(brentford))
  try {
    const teams = await getTeams('PL', '2026')
    expect(teams.map(({ venue }) => venue)).toEqual(['Gtech Community Stadium', 'Hill Dickinson Stadium', 'Provider Stadium'])
    const profile = await getTeam('402')
    expect(profile).toMatchObject({ id: '402', venue: teams[0].venue })
    expect(profile.owner).toBeUndefined()
    expect(profile.sponsor).toBeUndefined()
  } finally {
    fetch.mockRestore()
  }
})

test('orders the newest matchdays first and keeps future fixtures in kickoff order', () => {
  const now = Date.parse('2026-11-28T12:00:00Z')
  const fixtures = [
    { id: '1', status: 'FINISHED', matchday: 1, utcDate: '2026-08-16T13:00:00Z' },
    { id: '15', status: 'TIMED', matchday: 15, utcDate: '2026-12-05T15:00:00Z' },
    { id: '13', status: 'FINISHED', matchday: 13, utcDate: '2026-11-21T15:00:00Z' },
    { id: '14-live', status: 'IN_PLAY', matchday: 14, utcDate: '2026-11-28T11:00:00Z' },
    { id: '14-older', status: 'FINISHED', matchday: 14, utcDate: '2026-11-27T19:00:00Z' },
    { id: '14-recent', status: 'FINISHED', matchday: 14, utcDate: '2026-11-28T10:00:00Z' },
    { id: '14-later', status: 'SCHEDULED', matchday: 14, utcDate: '2026-11-28T16:00:00Z' },
    { id: '12-delayed', status: 'TIMED', matchday: 12, utcDate: '2026-11-25T20:00:00Z' },
    { id: 'old-unassigned', status: 'FINISHED', utcDate: '2026-10-02T19:00:00Z' },
    { id: 'new-unassigned', status: 'FINISHED', utcDate: '2026-11-02T19:00:00Z' },
  ]

  expect(getMatchdays(fixtures, now).map(({ day, matches }) => [day, matches.map(({ id }) => id)])).toEqual([
    [14, ['14-live', '14-recent', '14-older', '14-later']], [12, ['12-delayed']], [13, ['13']], [1, ['1']], [0, ['new-unassigned', 'old-unassigned']],
  ])
  expect(getUpcomingFixtures(fixtures, now).map(({ id }) => id)).toEqual(['14-later', '15'])
})

test('accepts supported browser push endpoints and rejects other destinations', () => {
  expect(endpointSchema.safeParse('https://fcm.googleapis.com/fcm/send/subscription').success).toBe(true)
  for (const endpoint of [
    'http://fcm.googleapis.com/fcm/send/subscription',
    'https://fcm.googleapis.com:8080/fcm/send/subscription',
    'https://example.com',
    'https://fcm.googleapis.com.example.com',
  ]) {
    expect(endpointSchema.safeParse(endpoint).success).toBe(false)
  }
  expect(subscriptionSchema.safeParse({
    endpoint: 'https://web.push.apple.com/token',
    keys: { p256dh: 'A'.repeat(87), auth: 'A'.repeat(22) },
    locale: 'vi',
  }).success).toBe(true)
})

test('the English and Vietnamese catalogs expose the same message keys', () => {
  const en = require('../messages/en.json')
  const vi = require('../messages/vi.json')
  const keys = (catalog) => Object.entries(catalog)
    .flatMap(([namespace, entries]) => Object.keys(entries).map((key) => namespace + '.' + key))
    .sort()
  expect(keys(vi)).toEqual(keys(en))
})
