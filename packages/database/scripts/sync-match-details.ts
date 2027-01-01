import { createPrismaClient } from '../src/create-client'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { setTimeout } from 'node:timers/promises'
import { parse } from 'dotenv'
import { archiveDivision, archiveUrl, parseFootballResultsCsv, verifiedArchiveStatistics } from '../src/football-results-archive'
import { ApiFootballPlanError, apiFootballCoverage, apiFootballMatchClient, matchesApiFootballFixture } from '../src/api-football-match-details'
import { highlightlyClient, highlightlyCoverage, highlightlyLeagueName, matchesHighlightlyFixture, type HighlightlyMatch } from '../src/highlightly-match-details'
import { fixtureFingerprint, hasBookingRecipient, matchCoverageCounts, readMatchCoverage, type CoverageEvent, type MatchCoverage, type HighlightlyFixtureLink } from '../src/match-coverage'
import { saveMatchCoverage } from '../src/save-match-coverage'
import { analyticsRequests, AnalyticsBudgetReached } from '../src/analytics-requests'
import { matchesPitchFixture, pitchApiClient, pitchApiEvents, pitchApiLineups, type PitchEvents, type PitchLineups } from '../src/pitch-api-match-details'
import { enrichSoccerdataApiBookings, matchesSoccerdataApiFixture, soccerdataApiFixtures } from '../src/soccerdataapi-bookings'

const argument = (name: string) => process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3)
const source = argument('source') ?? 'archive'
const year = argument('season') ? Number(argument('season')) : undefined
const league = 'Premier League'
if (argument('league') && argument('league')?.trim().toLowerCase() !== league.toLowerCase()) throw new Error('Only Premier League is supported')
const matchId = argument('match') ? Number(argument('match')) : undefined
const matchday = argument('matchday') ? Number(argument('matchday')) : undefined
const recentHours = argument('recent-hours') ? Number(argument('recent-hours')) : undefined
const write = process.argv.includes('--write')
const watch = process.argv.includes('--watch')
const currentSeason = process.argv.includes('--current-season')
const latestFirst = process.argv.includes('--latest-first')
const retryIncomplete = process.argv.includes('--retry-incomplete')
const extended = process.argv.includes('--extended')
const budget = Number(argument('requests') ?? 80)
const db = createPrismaClient()
const team = { select: { id: true, name: true, shortName: true } } as const
const HOUR = 60 * 60_000

function mergeCoverage(previous: MatchCoverage, incoming: MatchCoverage) {
  const result = { ...incoming }
  if (previous.lineups && incoming.lineups) {
    const teams = new Map(previous.lineups.values.map((entry) => [entry.teamId, entry]))
    if (previous.lineups.source === incoming.lineups.source) {
      for (const entry of incoming.lineups.values) {
        const saved = teams.get(entry.teamId)
        const starters = saved && saved.players.length >= entry.players.length ? saved : entry
        const bench = (entry.bench?.length ?? 0) >= (saved?.bench?.length ?? 0) ? entry.bench : saved?.bench
        teams.set(entry.teamId, { ...starters, ...(bench && { bench }) })
      }
      result.lineups = { ...incoming.lineups, values: [...teams.values()] }
    } else if (previous.lineups.values.some((saved) => !incoming.lineups?.values.some((entry) =>
      entry.teamId === saved.teamId && entry.players.length >= saved.players.length &&
      (entry.bench?.length ?? 0) >= (saved.bench?.length ?? 0)))) {
      delete result.lineups
    }
  }
  if (previous.events && incoming.events) {
    if (previous.events.values.length > incoming.events.values.length) delete result.events
    else {
      const sameBooking = (a: CoverageEvent, b: CoverageEvent) =>
        a.eventType === 'booking' && b.eventType === 'booking' && a.team.id === b.team.id &&
        a.card === b.card && a.minute === b.minute && a.injuryTime === b.injuryTime
      const values = incoming.events.values.map(event => {
        if (event.eventType !== 'booking' || hasBookingRecipient(event)) return event
        const matches = previous.events!.values.filter(row => row.bookingRecipient && sameBooking(row, event))
        const pending = incoming.events!.values.filter(row => !hasBookingRecipient(row) && sameBooking(row, event))
        return matches.length === 1 && pending.length === 1 ? { ...event, bookingRecipient: matches[0].bookingRecipient } : event
      })
      result.events = { ...incoming.events, values }
    }
  }
  if (previous.statistics && incoming.statistics &&
    Object.keys(previous.statistics.values).length > Object.keys(incoming.statistics.values).length) delete result.statistics
  if (previous.statistics && incoming.statistics && previous.statistics.source === incoming.statistics.source) {
    const values = { ...previous.statistics.values }
    for (const key of Object.keys(incoming.statistics.values) as (keyof typeof values)[]) {
      const pair = incoming.statistics.values[key]
      const saved = values[key]
      if (pair) values[key] = { home: pair.home ?? saved?.home ?? null, away: pair.away ?? saved?.away ?? null }
    }
    result.statistics = { ...incoming.statistics, values }
  }
  return result
}

function hasBench(coverage: MatchCoverage) {
  return coverage.lineups?.values.filter(({ bench }) => bench?.length).length === 2
}

function hasCards(coverage: MatchCoverage) {
  const values = coverage.discipline?.values ?? coverage.statistics?.values
  return [values?.yellowCards, values?.redCards]
    .every((pair) => pair?.home != null && pair.away != null)
}

async function runCycle() {
  const key = process.env.HIGHLIGHTLY_API_KEY
  if (source === 'highlightly' && !key) throw new Error('HIGHLIGHTLY_API_KEY is required for Highlightly')
  const pitchKey = process.env.PITCH_API_KEY?.trim()
  if (source === 'pitch-api' && !pitchKey) throw new Error('PITCH_API_KEY is required for PitchAPI')
  const soccerdataKey = process.env.SOCCER_DATA_API_KEY?.trim()
  if (source === 'soccerdataapi-bookings' && !soccerdataKey) throw new Error('SOCCER_DATA_API_KEY is required for SoccerDataAPI')
  const scheduledRunId = write && source === 'highlightly' && process.env.GITHUB_EVENT_NAME === 'schedule'
    ? process.env.GITHUB_RUN_ID : undefined

  const fixtures = await db.match.findMany({
    where: { status: 'FINISHED', score: { isNot: null }, ...((league || source === 'pitch-api') && { league: { name: { equals: league ?? 'Premier League', mode: 'insensitive' } } }),
      ...(year ? { season: { year } } : (currentSeason || watch) && !matchId ? { season: { isCurrent: true } } : {}),
      ...(matchId && { id: matchId }), ...(matchday && { matchday }) },
    select: {
      id: true, utcDate: true, rawData: true, apiFootballId: true, matchday: true,
      league: { select: { name: true } }, season: { select: { year: true } },
      homeTeam: team, awayTeam: team, score: { select: { homeTeamGoals: true, awayTeamGoals: true } },
    },
    orderBy: [{ utcDate: latestFirst ? 'desc' : 'asc' }, { id: 'asc' }],
  })
  const groups = new Map<string, typeof fixtures>()
  const checkedKey = source === 'highlightly' ? 'highlightlyCheckedAt' : source === 'pitch-api' ? 'pitchApiCheckedAt' : 'apiFootballCheckedAt'
  const now = Date.now()
  for (const fixture of fixtures) {
    const age = now - +fixture.utcDate
    if (recentHours !== undefined && age > recentHours * HOUR) continue
    const saved = readMatchCoverage(fixture.rawData)
    if (source === 'soccerdataapi-bookings' && !saved.events?.values.some(event => event.eventType === 'booking' && !hasBookingRecipient(event))) continue
    const fields = matchCoverageCounts(saved)
    const covered = source === 'soccerdataapi-bookings' ? false
      : source === 'archive' ? fields.statistics && (!extended || hasCards(saved))
      : source === 'pitch-api' ? fields.events && fields.lineups && (!extended || hasBench(saved))
      : fields.statistics && fields.events && fields.lineups && (!extended || (hasBench(saved) && hasCards(saved)))
    const retryInterval = age < 24 * HOUR ? 30 * 60_000 : 12 * HOUR
    const checkedRecently = source !== 'archive' && source !== 'soccerdataapi-bookings' && now - Date.parse(saved[checkedKey] ?? '') < retryInterval
    if (!fixture.season || (!matchId && (covered || (checkedRecently && !retryIncomplete)))) continue
    const group = `${fixture.league.name}:${fixture.season.year}`
    const rows = groups.get(group) ?? []
    rows.push(fixture)
    groups.set(group, rows)
  }

  const requests = analyticsRequests(budget, source === 'api-football' ? 6500 : source === 'pitch-api' ? 300 : 0)
  const highlightly = source === 'highlightly' && key ? highlightlyClient(key, requests.request) : null
  const webEnvPath = new URL('../../../apps/web/.env', import.meta.url)
  const webEnv = source === 'api-football' && existsSync(webEnvPath) ? parse(readFileSync(webEnvPath)) : {}
  const apiKey = process.env.API_FOOTBALL_API_KEY || webEnv.API_FOOTBALL_API_KEY
  if (source === 'api-football' && !apiKey) throw new Error('API_FOOTBALL_API_KEY is required for API-Football')
  const apiFootball = source === 'api-football' && apiKey ? apiFootballMatchClient(apiKey, requests.request) : null
  const pitchApi = source === 'pitch-api' && pitchKey ? pitchApiClient(pitchKey, requests.request) : null

  const enriched = new Set<number>()
  let batchEnabled = true
  let nextRun = 15 * 60_000
  const savedById = new Map(fixtures.map((match) => [match.id, readMatchCoverage(match.rawData)]))
  type Fixture = (typeof fixtures)[number]

  async function save(fixture: Fixture, coverage: MatchCoverage) {
    if (!Object.keys(coverage).length) return
    const previous = savedById.get(fixture.id) ?? {}
    const patch = mergeCoverage(previous, coverage)
    if (scheduledRunId) {
      const before = matchCoverageCounts(previous)
      const after = matchCoverageCounts({ ...previous, ...patch })
      if (!(before.statistics && before.events && before.lineups) && after.statistics && after.events && after.lineups) {
        patch.scheduledHighlightlyImport = { fingerprint: fixtureFingerprint(fixture), runId: scheduledRunId }
      }
    }
    if (!Object.keys(patch).length || (write && !(await saveMatchCoverage(db, fixture, patch)))) return
    savedById.set(fixture.id, { ...previous, ...patch })
    const fields = matchCoverageCounts(patch)
    if (fields.statistics || fields.events || fields.lineups || patch.discipline) enriched.add(fixture.id)
  }

  try {
    for (const rows of groups.values()) {
      const group = rows[0]
      const season = group.season!.year
      const division = archiveDivision(group.league.name)
      const before = enriched.size
      if (source === 'soccerdataapi-bookings' && soccerdataKey) {
        const catalogue = await soccerdataApiFixtures(soccerdataKey, season, requests.request)
        for (const fixture of rows) {
          const candidates = catalogue.filter(row => matchesSoccerdataApiFixture(fixture, row))
          if (candidates.length !== 1) continue
          const reconcile = (previous: MatchCoverage) => {
            if (!previous.events) return null
            const values = enrichSoccerdataApiBookings(fixture, candidates[0], previous.events.values)
            const named = values.filter((event, index) => event !== previous.events!.values[index]).length
            return named ? { events: { ...previous.events, values }, named } : null
          }
          const result = write ? await db.$transaction(async tx => {
            const [row] = await tx.$queryRaw<{ rawData: unknown }[]>`SELECT "rawData" FROM matches WHERE id = ${fixture.id} FOR UPDATE`
            const change = reconcile(readMatchCoverage(row?.rawData))
            if (!change || !await saveMatchCoverage(tx, fixture, { events: change.events })) return null
            return change
          }) : reconcile(savedById.get(fixture.id) ?? {})
          if (!result) continue
          savedById.set(fixture.id, { ...savedById.get(fixture.id), events: result.events })
          enriched.add(fixture.id)
          console.log(JSON.stringify({ matchId: fixture.id, namedBookings: result.named }))
        }
      } else if (source === 'archive') {
        if (!division) continue
        const response = await fetch(archiveUrl(season, division), { signal: AbortSignal.timeout(12_000), redirect: 'error' }).catch(() => null)
        if (!response?.ok) continue
        const results = parseFootballResultsCsv(await response.text())
        for (const fixture of rows) {
          const values = verifiedArchiveStatistics(fixture, results)
          if (!values) continue
          const source = 'football-data.co.uk'
          const hasStats = matchCoverageCounts(savedById.get(fixture.id) ?? {}).statistics
          const { yellowCards, redCards } = values
          const haveCardCounts = [yellowCards, redCards].some((pair) => pair?.home != null || pair?.away != null)
          await save(fixture, {
            ...(!hasStats && { statistics: { source, values } }),
            ...(haveCardCounts && { discipline: { source, values: { yellowCards, redCards } } }),
          })
        }
      } else if (pitchApi) {
        if (group.league.name !== 'Premier League') continue
        const list = await pitchApi.premierLeagueFixtures(season)
        const lastChecked = (fixture: Fixture) => Date.parse(savedById.get(fixture.id)?.pitchApiCheckedAt ?? '') || 0
        for (const fixture of rows.sort((a, b) => lastChecked(a) - lastChecked(b))) {
          const matches = list.filter(candidate => matchesPitchFixture(fixture, candidate))
          if (matches.length === 1) {
            const match = matches[0]
            const path = `/matches/${encodeURIComponent(match.id)}`
            const saved = savedById.get(fixture.id) ?? {}
            const fields = matchCoverageCounts(saved)
            if (matchId || !fields.events) {
              const events = await pitchApi.get<PitchEvents>(`${path}/events`)
              await save(fixture, pitchApiEvents(fixture, match, events))
            }
            if (matchId || !fields.lineups || (extended && !hasBench(saved))) {
              const lineups = await pitchApi.get<PitchLineups>(`${path}/lineups`)
              await save(fixture, pitchApiLineups(fixture, match, lineups))
            }
          }
          await save(fixture, { pitchApiCheckedAt: new Date().toISOString() })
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
        if (unresolved.length && !matchId && !matchday && recentHours === undefined) {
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
          const saved = savedById.get(fixture.id) ?? {}
          const previous = matchCoverageCounts(saved)
          if (matchId || !previous.statistics || !previous.events || (extended && !hasCards(saved))) {
            const detail = await highlightly.details(link.id)
            if (detail && matchesHighlightlyFixture(fixture, detail, group.league.name)) {
              await save(fixture, highlightlyCoverage(fixture, detail))
            }
          }
          if (!previous.lineups || (extended && !hasBench(saved))) {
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
              : await apiFootball.season(39, season)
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
      console.log(`${group.league.name} ${season}: ${enriched.size - before} fixtures enriched`)
    }
  } catch (error) {
    if (!(error instanceof AnalyticsBudgetReached)) throw error
    console.log(`Match detail sync paused: ${error.reason}`)
    nextRun = error.retryMs || nextRun
  }

  const rounds = new Map<string, {
    finished: number
    statistics: number
    events: number
    twoStartingXIs: number
    completedBySchedule: { matchId: number; runId: string }[]
  }>()
  for (const fixture of fixtures) {
    const name = `${fixture.league.name} ${fixture.season?.year ?? '?'}, round ${fixture.matchday ?? '?'}`
    const counts = rounds.get(name) ?? { finished: 0, statistics: 0, events: 0, twoStartingXIs: 0, completedBySchedule: [] }
    const saved = savedById.get(fixture.id) ?? {}
    const coverage = matchCoverageCounts(saved)
    counts.finished++
    counts.statistics += Number(coverage.statistics)
    counts.events += Number(coverage.events)
    counts.twoStartingXIs += Number(coverage.lineups)
    const proof = saved.scheduledHighlightlyImport
    if (coverage.statistics && coverage.events && coverage.lineups && proof?.fingerprint === fixtureFingerprint(fixture)) {
      counts.completedBySchedule.push({ matchId: fixture.id, runId: proof.runId })
    }
    rounds.set(name, counts)
  }
  console.log(JSON.stringify({
    write, source, finished: fixtures.length, enriched: enriched.size, enrichedMatches: [...enriched], requests: requests.count,
    rounds: Object.fromEntries(rounds),
  }))

  const summary = process.env.GITHUB_STEP_SUMMARY
  const repository = process.env.GITHUB_REPOSITORY
  const latest = fixtures[0]
  if (summary && repository && write && source === 'highlightly' && currentSeason && league && latest?.season) {
    const { year } = latest.season
    const scheduledRounds = await db.match.groupBy({
      by: ['matchday'],
      where: { league: { name: { equals: league, mode: 'insensitive' } }, season: { isCurrent: true, year } },
      _count: true,
      orderBy: { matchday: 'asc' },
    })
    const latestFinishedRound = Math.max(...fixtures.map((fixture) => fixture.matchday ?? 0))
    const table = [
      `## ${latest.league.name} post-match analytics`,
      '',
      '| Round | Final scores | Statistics | Events | Two starting XIs | Completed by schedule |',
      '| --- | ---: | ---: | ---: | ---: | ---: |',
    ]
    const evidence: string[] = []
    for (const round of scheduledRounds) {
      if (round.matchday === null || round.matchday < latestFinishedRound - 1 || round.matchday > latestFinishedRound + 1) continue
      const counts = rounds.get(`${latest.league.name} ${year}, round ${round.matchday}`)
      const total = round._count
      const proofs = counts?.completedBySchedule ?? []
      table.push(`| ${round.matchday} | ${counts?.finished ?? 0}/${total} | ${counts?.statistics ?? 0}/${total} | ${counts?.events ?? 0}/${total} | ${counts?.twoStartingXIs ?? 0}/${total} | ${proofs.length}/${total} |`)
      if (proofs.length) {
        const links = proofs.map(({ matchId, runId }) => `[${matchId}](https://github.com/${repository}/actions/runs/${runId})`)
        evidence.push(`Round ${round.matchday} fixtures completed by scheduled runs ${links.join(', ')}.`)
      }
    }
    appendFileSync(summary, [...table, '', ...evidence, ''].join('\n'))
  }
  return nextRun
}

async function run() {
  if (!['archive', 'highlightly', 'api-football', 'pitch-api', 'soccerdataapi-bookings'].includes(source) ||
    (source === 'pitch-api' && league !== undefined && league.toLowerCase() !== 'premier league') ||
    (year !== undefined && (!Number.isInteger(year) || year < 1992)) ||
    (matchId !== undefined && (!Number.isSafeInteger(matchId) || matchId < 1)) ||
    (matchday !== undefined && (!Number.isSafeInteger(matchday) || matchday < 1)) ||
    (recentHours !== undefined && (!Number.isSafeInteger(recentHours) || recentHours < 1)) ||
    !Number.isInteger(budget) || budget < 1 || (watch && !write)) {
    throw new Error('Use --source=archive|highlightly|api-football|pitch-api|soccerdataapi-bookings, optional --match, --matchday, --league, --season, --current-season, --latest-first, --recent-hours, --retry-incomplete, --requests, --write, --watch (with --write)')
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
