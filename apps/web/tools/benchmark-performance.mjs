import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { once } from 'node:events'

const databaseUrl = new URL(process.env.PERF_DATABASE_URL ?? 'postgresql://invalid')
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(databaseUrl.hostname) &&
  databaseUrl.pathname === '/football_performance', 'Use a dedicated local football_performance database')
const require = createRequire(new URL('../../../packages/database/package.json', import.meta.url))
const { PrismaClient } = require('@prisma/client')
const db = new PrismaClient({ datasources: { db: { url: String(databaseUrl) } } })
const standalone = resolve(process.argv[2] ?? 'apps/web/.next/standalone')
const rounds = 5
const concurrency = 8
const warmRequests = 64
const teamId = 200_000
const playerId = 300_000
const matchId = 400_000
const liveId = 410_000
const upcomingId = 420_000
const seasonYear = 2026
const names = ['Arsenal FC', 'Chelsea FC', 'Liverpool FC', 'Newcastle United FC', 'Everton FC',
  'Manchester City FC', 'Manchester United FC', 'Sunderland AFC', 'Aston Villa FC', 'Fulham FC',
  'Brentford FC', 'Brighton & Hove Albion FC', 'Leeds United FC', 'West Ham United FC', 'Burnley FC',
  'Crystal Palace FC', 'Nottingham Forest FC', 'Wolverhampton Wanderers FC', 'Tottenham Hotspur FC', 'AFC Bournemouth']
const players = Array.from({ length: 600 }, (_, index) => ({
  id: playerId + index, name: `Benchmark Player ${index}`, position: 'MIDFIELDER',
}))
const club = (index) => teamId + (index % names.length)

async function seed() {
  if (await db.team.findUnique({ where: { id: teamId } })) return
  assert.equal(await db.league.count(), 0, 'Start with an empty benchmark database')
  const today = new Date()
  const dayMs = 86_400_000
  const season = { leagueId: 2021, year: seasonYear,
    startDate: new Date('2026-08-01'), endDate: new Date('2027-06-01'), isCurrent: true }
  await db.$transaction(async (tx) => {
    await tx.league.create({ data: { id: 2021, name: 'Premier League', country: 'England' } })
    const { id: seasonId } = await tx.season.create({ data: season })
    const pastSeason = { ...season, year: seasonYear - 1,
      startDate: new Date('2025-08-01'), endDate: new Date('2026-06-01'), isCurrent: false }
    const { id: pastSeasonId } = await tx.season.create({ data: pastSeason })
    await tx.team.createMany({ data: names.map((name, n) => ({ id: club(n), name, shortName: name.replace(/ FC$/, '') })) })
    await tx.teamSeason.createMany({ data: names.map((_, n) => ({ teamId: club(n), seasonId })) })
    await tx.player.createMany({ data: players })
    await tx.playerTeam.createMany({ data: players.map(({ id }, n) => ({ playerId: id, teamId: club(n) })) })
    await tx.playerSeasonSnapshot.createMany({ data: players.slice(0, 2).map(({ id }, n) => ({
      playerId: id, teamId: club(n), seasonId, metrics: { matchesPlayed: 12, minutesPlayed: 1080, goals: 3 + n, assists: 5 },
    })) })
    const past = Array.from({ length: 510 }, (_, n) => ({
      id: matchId + n, leagueId: season.leagueId, seasonId: n < 130 ? seasonId : pastSeasonId,
      status: 'FINISHED', matchday: 1 + Math.floor((n < 130 ? n : n - 130) / 10),
      homeTeamId: club(n), awayTeamId: club(n + 1 + Math.floor(n / 20) % (names.length - 1)),
      utcDate: new Date(+today - (n + 2) * dayMs),
    }))
    const upcoming = [0, 1, 2].map(n => ({
      id: upcomingId + n, leagueId: season.leagueId, seasonId, status: 'TIMED', matchday: 14,
      homeTeamId: club(n), awayTeamId: club(n + 1), utcDate: new Date(+today + 7 * dayMs),
    }))
    await tx.match.createMany({ data: [...past, ...upcoming, {
      id: liveId, leagueId: season.leagueId, seasonId, status: 'IN_PLAY', minute: 48, matchday: 13,
      homeTeamId: club(0), awayTeamId: club(1), utcDate: new Date(+today - 60 * 60_000),
    }] })
    await tx.matchScore.createMany({ data: [...past.map(({ id }, n) => ({
      matchId: id, homeTeamGoals: n % 5, awayTeamGoals: (n + 1) % 3,
    })), { matchId: liveId, homeTeamGoals: 0, awayTeamGoals: 0 }] })
  })
}

let providerRequests = 0
const provider = createServer(async (request, response) => {
  providerRequests++
  const url = new URL(request.url, 'http://local.test')
  const index = Number(url.searchParams.get('id')) - playerId
  const team = Number(url.searchParams.get('team'))
  const lookup = url.pathname === '/teams'
    ? names.map((name, n) => ({ team: { id: club(n), name } }))
    : url.pathname === '/players/squads'
      ? [{ team: { id: team }, players: players.filter(({ id }) => club(id - playerId) === team) }]
      : url.pathname === '/players' && players[index] ? [{
        player: players[index],
        statistics: [{ team: { id: club(index) }, league: { id: 39, name: 'Premier League', season: seasonYear },
          games: { appearences: 12, minutes: 1080 }, goals: { total: 3, assists: 5 } }],
      }] : null
  await delay(35)
  response.writeHead(lookup ? 200 : 404, { 'Content-Type': 'application/json' })
  response.end(JSON.stringify({ response: lookup ?? [] }))
})

function compare(first) {
  return '/api/persons/compare?' + new URLSearchParams({
    p1: playerId + first, p2: playerId + first + 1,
    p1TeamId: club(first), p2TeamId: club(first + 1), p1Competition: 'PL', p2Competition: 'PL',
  })
}

const cases = [
  { name: 'match-upcoming', path: n => `/api/matches/${upcomingId + n % 3}`, valid: d => !!d.prediction },
  { name: 'match-live', path: () => `/api/matches/${liveId}`, valid: d => d.status === 'IN_PLAY' },
  { name: 'match-finished', path: n => `/api/matches/${matchId + n % 3 * 60}`, valid: d => d.status === 'FINISHED' },
  { name: 'compare-database', path: () => compare(0), valid: d => d.comparable === true },
  { name: 'compare-provider', path: () => compare(2), valid: d => d.comparable === true },
  { name: 'search', path: n => '/api/search?' + new URLSearchParams({
    query: ['Benchmark Player 25', 'Arsenal', 'Arsenal vs Chelsea'][n % 3],
  }), valid: d => d.players?.length || d.teams?.length || d.matches?.length },
]

function readTiming(header) {
  return Object.fromEntries(header.split(',').map(part => {
    const [name, ...metrics] = part.trim().split(';')
    return [name, Object.fromEntries(metrics.map(metric => {
      const [key, value] = metric.split('=')
      return [key, Number(value.replaceAll('"', ''))]
    }))]
  }))
}

async function sample(origin, scenario, index) {
  const start = performance.now()
  try {
    const reply = await fetch(origin + scenario.path(index), { signal: AbortSignal.timeout(10_000) })
    const body = await reply.json()
    const duration = performance.now() - start
    const timing = readTiming(reply.headers.get('server-timing') ?? '')
    const valid = reply.ok && scenario.valid(body)
    assert.ok(!valid || timing.db && timing.provider, 'Missing database or provider timing')
    return { duration, error: valid ? undefined : `HTTP ${reply.status}, unexpected response`,
      dbMs: timing.db?.dur ?? 0, queries: timing.db?.desc ?? 0, appMs: timing.app?.dur ?? 0,
      attempts: timing.provider?.desc ?? 0, fitMs: timing['prediction-fit']?.dur ?? 0,
      fits: timing['prediction-fit']?.desc ?? 0, prediction: body.prediction }
  } catch (error) {
    return { duration: performance.now() - start, error: error.message }
  }
}

async function runBatch(origin, scenario, size) {
  const before = providerRequests
  const samples = []
  for (let start = 0; start < size; start += concurrency) {
    samples.push(...await Promise.all(Array.from({ length: Math.min(concurrency, size - start) },
      (_, n) => sample(origin, scenario, start + n))))
  }
  return { samples, providerCalls: providerRequests - before }
}

function summarize(batches) {
  const rows = batches.flatMap(({ samples }) => samples)
  const sum = (key) => rows.reduce((value, row) => value + (row[key] ?? 0), 0)
  const p95 = (key) => {
    const values = rows.map(row => row[key]).filter(Number.isFinite).sort((a, b) => a - b)
    return Number(values[Math.ceil(values.length * 0.95) - 1]?.toFixed(2))
  }
  return {
    requests: rows.length, errors: rows.filter(row => row.error).length,
    firstError: rows.find(row => row.error)?.error,
    p95Ms: p95('duration'), appP95Ms: p95('appMs'), dbP95Ms: p95('dbMs'),
    prismaOperations: sum('queries'), fetchAttempts: sum('attempts'),
    providerCalls: batches.reduce((value, batch) => value + batch.providerCalls, 0),
    poissonFits: sum('fits'), fitMs: Number(sum('fitMs').toFixed(2)),
    prediction: rows.find(row => row.prediction)?.prediction,
  }
}

const livePath = '/api/matches?status=IN_PLAY,PAUSED&recentResults=true'

async function checkLive(origin) {
  const read = async () => {
    const response = await fetch(origin + livePath, { signal: AbortSignal.timeout(4000) })
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const body = await response.json()
    assert.ok(response.ok && body.matches)
    return body
  }
  assert.equal((await read()).matches.find(match => match.id === liveId).score.fullTime.home, 0)
  const start = performance.now()
  const stamped = new Date()
  const update = {
    match_id: liveId, status: 'IN_PLAY', minute: 49, score_id: randomUUID(),
    fetched_at: stamped, provider_updated_at: stamped, home_goals: 1, away_goals: 0, winner: 'HOME',
  }
  try {
    await db.$queryRaw`SELECT public.apply_live_match_updates(${JSON.stringify([update])}::jsonb, ${stamped})`
    while (performance.now() - start < 5000) {
      const result = await read()
      const match = result.matches.find(item => item.id === liveId)
      if (match?.score.fullTime.home === 1 && Date.parse(result.providerCheckedAt) >= +stamped) {
        return Number((performance.now() - start).toFixed(2))
      }
      await delay(100)
    }
    throw new Error('Live goal and provider check did not reach the feed within one 5 s browser poll')
  } finally {
    await db.match.update({ where: { id: liveId }, data: {
      minute: 48, providerUpdatedAt: null, providerFetchedAt: null, score: { update: { homeTeamGoals: 0 } },
    } })
  }
}

async function startNext(directory, providerOrigin) {
  const portReservation = createServer().listen(0, '127.0.0.1')
  await once(portReservation, 'listening')
  const port = portReservation.address().port
  await new Promise(resolveClose => portReservation.close(resolveClose))
  const origin = `http://127.0.0.1:${port}`
  const web = spawn(process.execPath, ['server.js'], { cwd: join(directory, 'apps/web'), env: {
    PATH: process.env.PATH, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1',
    HOSTNAME: '127.0.0.1', PORT: String(port), DATABASE_URL: String(databaseUrl),
    NEXTAUTH_SECRET: 'local-performance-test-disposable-session-secret', NEXTAUTH_URL: origin,
    FOOTBALL_DATA_API_KEY: 'benchmark', FOOTBALL_DATA_API_URL: providerOrigin,
    API_FOOTBALL_API_KEY: 'benchmark', API_FOOTBALL_API_URL: providerOrigin,
    API_FOOTBALL_SEASON: String(seasonYear), PERFORMANCE_QUERY_TIMING: '1',
  }, stdio: ['ignore', 'ignore', 'pipe'] })
  let diagnostics = ''
  web.stderr.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-3000) })
  for (let n = 0; n < 100 && web.exitCode === null; n++) {
    if (await fetch(origin + '/api/health', { signal: AbortSignal.timeout(500) }).then(reply => reply.ok, () => false)) {
      return { origin, web, diagnostics: () => diagnostics }
    }
    await delay(100)
  }
  web.kill()
  throw new Error('Benchmark Next server could not start. ' + diagnostics)
}

try {
  await seed()
  provider.listen(0, '127.0.0.1')
  await once(provider, 'listening')
  const providerOrigin = `http://127.0.0.1:${provider.address().port}`
  const report = Object.fromEntries(cases.map(({ name }) => [name, { cold: [], warm: [] }]))
  const liveReplayMs = []
  for (let round = 0; round < rounds; round++) {
    const directory = mkdtempSync(join(tmpdir(), 'football-perf-'))
    let instance
    try {
      cpSync(standalone, directory, { recursive: true, verbatimSymlinks: true,
        filter: path => !basename(path).startsWith('.env') && !path.endsWith('/.next/cache') })
      instance = await startNext(directory, providerOrigin)
      for (const scenario of cases) {
        const buckets = report[scenario.name]
        buckets.cold.push(await runBatch(instance.origin, scenario, concurrency))
        buckets.warm.push(await runBatch(instance.origin, scenario, warmRequests))
      }
      liveReplayMs.push(await checkLive(instance.origin))
      console.error(`Completed round ${round + 1}/${rounds}`)
      if (instance.diagnostics()) console.error(instance.diagnostics())
    } finally {
      if (instance?.web.exitCode === null) {
        instance.web.kill()
        await once(instance.web, 'exit')
      }
      rmSync(directory, { recursive: true, force: true })
    }
  }
  const measurements = Object.fromEntries(Object.entries(report).map(([name, { cold, warm }]) =>
    [name, { cold: summarize(cold), warm: summarize(warm) }]))
  console.log(JSON.stringify({ rounds, concurrency, warmRequests, measurements, liveReplayMs }, null, 2))
  if (Object.values(measurements).some(({ cold, warm }) => cold.errors || warm.errors)) process.exitCode = 1
} finally {
  provider.close()
  await db.$disconnect()
}
