import { PrismaClient } from '@prisma/client'
import { existsSync, readFileSync } from 'node:fs'
import { setTimeout } from 'node:timers/promises'
import { parse } from 'dotenv'
import { archiveDivision, archiveUrl, parseFootballResultsCsv, verifiedArchiveStatistics } from '../src/football-results-archive'
import { ApiFootballPlanError, apiFootballCoverage, apiFootballMatchClient, matchesApiFootballFixture } from '../src/api-football-match-details'
import { highlightlyClient, highlightlyCoverage, highlightlyLeagueName, matchesHighlightlyFixture, type HighlightlyMatch } from '../src/highlightly-match-details'
import { fixtureFingerprint, matchCoverageCounts, readMatchCoverage, type MatchCoverage, type HighlightlyFixtureLink } from '../src/match-coverage'
import { saveMatchCoverage } from '../src/save-match-coverage'

const argument = (name: string) => process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3)
const source = argument('source') ?? 'archive'
const year = argument('season') ? Number(argument('season')) : undefined
const league = argument('league')
const matchId = argument('match') ? Number(argument('match')) : undefined
const matchday = argument('matchday') ? Number(argument('matchday')) : undefined
const write = process.argv.includes('--write')
const watch = process.argv.includes('--watch')
const budget = Number(argument('requests') ?? 80)
const db = new PrismaClient()
const team = { select: { id: true, name: true, shortName: true } } as const
const HOUR = 60 * 60_000

class RequestBudgetReached extends Error {
  constructor(readonly reason: 'run-budget' | 'provider-quota', readonly retryMs = 0) {
    super(reason)
  }
}

function retryAfter(headers: Headers) {
  const value = headers.get('retry-after')
  if (!value) return HOUR
  const seconds = Number(value)
  return Math.max(60_000, Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now()) || HOUR
}

function mergeCoverage(previous: MatchCoverage, incoming: MatchCoverage) {
  const result = { ...incoming }
  if (previous.lineups && incoming.lineups) {
    const teams = new Map(previous.lineups.values.map((entry) => [entry.teamId, entry]))
    for (const entry of incoming.lineups.values) {
      if ((teams.get(entry.teamId)?.players.length ?? 0) < entry.players.length) teams.set(entry.teamId, entry)
    }
    result.lineups = { ...incoming.lineups, values: [...teams.values()] }
  }
  if (previous.events && incoming.events && previous.events.values.length > incoming.events.values.length) delete result.events
  if (previous.statistics && incoming.statistics &&
    Object.keys(previous.statistics.values).length > Object.keys(incoming.statistics.values).length) delete result.statistics
  return result
}

async function runCycle() {
  const key = process.env.HIGHLIGHTLY_API_KEY
  if (source === 'highlightly' && !key) throw new Error('HIGHLIGHTLY_API_KEY is required for Highlightly')

  const fixtures = await db.match.findMany({
    where: { status: 'FINISHED', score: { isNot: null }, ...(league && { league: { name: { equals: league, mode: 'insensitive' } } }),
      ...(year ? { season: { year } } : watch && !matchId ? { season: { isCurrent: true } } : {}),
      ...(matchId && { id: matchId }), ...(matchday && { matchday }) },
    select: {
      id: true, utcDate: true, rawData: true, apiFootballId: true,
      league: { select: { name: true } }, season: { select: { year: true } },
      homeTeam: team, awayTeam: team, score: { select: { homeTeamGoals: true, awayTeamGoals: true } },
    },
    orderBy: [{ utcDate: 'asc' }, { id: 'asc' }],
  })
  const groups = new Map<string, typeof fixtures>()
  const checkedKey = source === 'highlightly' ? 'highlightlyCheckedAt' : 'apiFootballCheckedAt'
  for (const fixture of fixtures) {
    const saved = readMatchCoverage(fixture.rawData)
    const fields = matchCoverageCounts(saved)
    const covered = source === 'archive' ? fields.statistics : fields.statistics && fields.events && fields.lineups
    const checkedRecently = source !== 'archive' && Date.now() - Date.parse(saved[checkedKey] ?? '') < 12 * HOUR
    if (!fixture.season || (!matchId && (covered || checkedRecently))) continue
    const group = `${fixture.league.name}:${fixture.season.year}`
    const rows = groups.get(group) ?? []
    rows.push(fixture)
    groups.set(group, rows)
  }

  let requests = 0
  let quota = Infinity
  let quotaRetry = HOUR
  let nextRequest = 0
  const request = async (url: URL, init: RequestInit) => {
    if (quota <= 0) throw new RequestBudgetReached('provider-quota', quotaRetry)
    if (requests >= budget) throw new RequestBudgetReached('run-budget')
    if (source === 'api-football' && nextRequest > Date.now()) await setTimeout(nextRequest - Date.now())
    nextRequest = Date.now() + 6500
    requests++
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(10000) })
    const remaining = response.headers.get('x-ratelimit-requests-remaining')
    if (remaining !== null && Number.isFinite(Number(remaining))) quota = Number(remaining)
    quotaRetry = retryAfter(response.headers)
    if (response.status === 429) throw new RequestBudgetReached('provider-quota', quotaRetry)
    return response
  }
  const highlightly = source === 'highlightly' && key ? highlightlyClient(key, request) : null
  const webEnvPath = new URL('../../../apps/web/.env', import.meta.url)
  const webEnv = source === 'api-football' && existsSync(webEnvPath) ? parse(readFileSync(webEnvPath)) : {}
  const apiKey = process.env.API_FOOTBALL_API_KEY || webEnv.API_FOOTBALL_API_KEY
  if (source === 'api-football' && !apiKey) throw new Error('API_FOOTBALL_API_KEY is required for API-Football')
  const apiFootball = source === 'api-football' && apiKey ? apiFootballMatchClient(apiKey, request) : null

  let enriched = 0
  let batchEnabled = true
  let nextRun = 15 * 60_000
  const counts = { statistics: 0, events: 0, lineups: 0 }
  const savedById = new Map(fixtures.map((match) => [match.id, readMatchCoverage(match.rawData)]))
  type Fixture = (typeof fixtures)[number]

  async function save(fixture: Fixture, coverage: MatchCoverage) {
    if (!Object.keys(coverage).length) return
    const previous = savedById.get(fixture.id) ?? {}
    const patch = mergeCoverage(previous, coverage)
    if (!Object.keys(patch).length || (write && !(await saveMatchCoverage(db, fixture, patch)))) return
    savedById.set(fixture.id, { ...previous, ...patch })
    const fields = matchCoverageCounts(patch)
    if (fields.statistics || fields.events || fields.lineups) enriched++
    for (const field of Object.keys(counts) as (keyof typeof counts)[]) counts[field] += Number(fields[field])
  }

  try {
    for (const rows of groups.values()) {
      const group = rows[0]
      const season = group.season!.year
      const division = archiveDivision(group.league.name)
      const before = enriched
      if (source === 'archive') {
        if (!division) continue
        const response = await fetch(archiveUrl(season, division), { signal: AbortSignal.timeout(12_000), redirect: 'error' }).catch(() => null)
        if (!response?.ok) continue
        const results = parseFootballResultsCsv(await response.text())
        for (const fixture of rows) {
          const values = verifiedArchiveStatistics(fixture, results)
          if (values) await save(fixture, { statistics: { source: 'football-data.co.uk', values } })
        }
      } else if (highlightly) {
        const linkFor = (fixture: Fixture) => {
          const link = savedById.get(fixture.id)?.highlightlyFixture
          return link?.fingerprint === fixtureFingerprint(fixture) ? link : undefined
        }
        const storeLinks = async (matches: HighlightlyMatch[], pending: Fixture[]) => {
          for (const fixture of pending) {
            if (linkFor(fixture)) continue
            const candidates = matches.filter((match) => matchesHighlightlyFixture(fixture, match, group.league.name))
            if (candidates.length !== 1) continue
            const { id, homeTeam, awayTeam } = candidates[0]
            const link: HighlightlyFixtureLink = {
              id, homeId: homeTeam.id, awayId: awayTeam.id, fingerprint: fixtureFingerprint(fixture),
            }
            await save(fixture, { highlightlyFixture: link })
          }
        }
        const unresolved = rows.filter((fixture) => !linkFor(fixture))
        const leagueFilter: Record<string, string> = group.league.name === 'Premier League' ? { leagueId: '33973' }
          : { leagueName: highlightlyLeagueName(group.league.name) }
        const listParams = { ...leagueFilter, season: String(season), limit: '100' }
        const dates = new Set<string>()
        if (unresolved.length && !matchId && !matchday) {
          for (let offset = 0; ; offset += 100) {
            const result = await highlightly.list({ ...listParams, offset: String(offset) })
            await storeLinks(result.matches, unresolved)
            if (offset + 100 >= result.total || result.matches.length < 100 || unresolved.every(linkFor)) break
          }
        }
        for (const fixture of rows) {
          const day = fixture.utcDate.toISOString().slice(0, 10)
          if (!linkFor(fixture) && !dates.has(day)) {
            const result = await highlightly.list({ ...listParams, date: day })
            dates.add(day)
            await storeLinks(result.matches, rows.filter((row) => row.utcDate.toISOString().startsWith(day)))
          }
          const link = linkFor(fixture)
          if (!link) {
            await save(fixture, { highlightlyCheckedAt: new Date().toISOString() })
            continue
          }
          const previous = matchCoverageCounts(savedById.get(fixture.id) ?? {})
          if (matchId || !previous.statistics || !previous.events) {
            const detail = await highlightly.details(link.id)
            if (detail && matchesHighlightlyFixture(fixture, detail, group.league.name)) {
              await save(fixture, highlightlyCoverage(fixture, detail))
            }
          }
          if (!previous.lineups) {
            const lineups = await highlightly.lineups(link.id)
            const detail = {
              id: link.id, date: fixture.utcDate.toISOString(),
              homeTeam: { id: link.homeId, name: fixture.homeTeam.name },
              awayTeam: { id: link.awayId, name: fixture.awayTeam.name },
            }
            await save(fixture, highlightlyCoverage(fixture, detail, lineups ?? undefined))
          }
          await save(fixture, { highlightlyCheckedAt: new Date().toISOString() })
        }
      } else if (apiFootball) {
        const linkedId = (fixture: Fixture) => {
          const link = savedById.get(fixture.id)?.apiFootballFixture
          return fixture.apiFootballId ?? (link?.fingerprint === fixtureFingerprint(fixture) ? link.id : undefined)
        }
        const pending = rows.filter((fixture) => !linkedId(fixture))
        if (pending.length) {
          try {
            const candidates = matchId
              ? await apiFootball.list(group.utcDate.toISOString().slice(0, 10))
              : await apiFootball.season(Number(process.env.API_FOOTBALL_LEAGUE_ID || webEnv.API_FOOTBALL_LEAGUE_ID || 39), season)
            for (const fixture of pending) {
              const matches = candidates.filter((entry) => matchesApiFootballFixture(fixture, entry))
              if (matches.length !== 1) continue
              await save(fixture, { apiFootballFixture: { id: matches[0].fixture.id, fingerprint: fixtureFingerprint(fixture) } })
            }
          } catch (error) {
            if (!(error instanceof ApiFootballPlanError)) throw error
            console.log(`API-Football did not grant access to the fixture list for ${group.league.name} ${season}.`)
          }
        }
        const linked = rows.flatMap((fixture) => {
          const id = linkedId(fixture)
          return id ? [{ fixture, id }] : []
        })
        for (let offset = 0; offset < linked.length; offset += 20) {
          const batch = linked.slice(offset, offset + 20)
          if (batchEnabled && batch.length > 1) {
            try {
              const results = await apiFootball.detailsBatch(batch.map(({ id }) => id))
              for (const { fixture, id } of batch) {
                const detail = results.find((entry) => entry.fixture.id === id)
                if (detail && matchesApiFootballFixture(fixture, detail)) {
                  await save(fixture, { ...apiFootballCoverage(fixture, detail), apiFootballCheckedAt: new Date().toISOString() })
                }
              }
              continue
            } catch (error) {
              if (!(error instanceof ApiFootballPlanError)) throw error
              batchEnabled = false
            }
          }
          for (const { fixture, id } of batch) {
            try {
              const detail = await apiFootball.details(id)
              if (detail && matchesApiFootballFixture(fixture, detail)) {
                await save(fixture, { ...apiFootballCoverage(fixture, detail), apiFootballCheckedAt: new Date().toISOString() })
              }
            } catch (error) {
              if (!(error instanceof ApiFootballPlanError)) throw error
              await save(fixture, { apiFootballCheckedAt: new Date().toISOString() })
            }
          }
        }
      }
      console.log(`${group.league.name} ${season}: ${enriched - before} fixtures enriched`)
    }
  } catch (error) {
    if (!(error instanceof RequestBudgetReached)) throw error
    console.log(`Match detail sync paused: ${error.reason}`)
    nextRun = error.retryMs || nextRun
  }

  const complete = [...savedById.values()].map(matchCoverageCounts)
  console.log({
    write, source, finished: fixtures.length, enriched, requests,
    coverage: {
      statistics: complete.filter((match) => match.statistics).length,
      events: complete.filter((match) => match.events).length,
      twoStartingXIs: complete.filter((match) => match.lineups).length,
    },
  })
  return nextRun
}

async function run() {
  if (!['archive', 'highlightly', 'api-football'].includes(source) ||
    (year !== undefined && (!Number.isInteger(year) || year < 1992)) ||
    (matchId !== undefined && (!Number.isSafeInteger(matchId) || matchId < 1)) ||
    (matchday !== undefined && (!Number.isSafeInteger(matchday) || matchday < 1)) ||
    !Number.isInteger(budget) || budget < 1 || (watch && !write)) {
    throw new Error('Use --source=archive|highlightly|api-football, optional --match, --matchday, --league, --season, --requests, --write, --watch (with --write)')
  }
  do {
    let delay = HOUR
    try {
      delay = await runCycle()
    } catch (error) {
      if (!watch) throw error
      console.error(error instanceof Error ? error.message : 'Match detail sync failed')
    }
    if (watch) {
      console.log(`Next match detail sync in ${Math.ceil(delay / 60_000)} minutes.`)
      await setTimeout(delay)
    }
  } while (watch)
}

void run().catch((error) => { console.error(error.message); process.exitCode = 1 }).finally(() => db.$disconnect())
