import { PrismaClient, type Prisma } from '@prisma/client'
import { analyticsRequests, AnalyticsBudgetReached } from '../src/analytics-requests'
import { fixtureFingerprint, readMatchCoverage, sameTeam, type CoverageFixture } from '../src/match-coverage'
import { saveMatchCoverage } from '../src/save-match-coverage'
import { nameKey, resolvePremierLeagueSeason, resolveRosterPlayer, uniqueMatch, verifiedProviderLinks } from './player-import-identity'

const arg = (key: string) => process.argv.find(value => value.startsWith(`--${key}=`))?.slice(key.length + 3)
const matchId = arg('match') === undefined ? undefined : Number(arg('match'))
const limit = arg('limit') === undefined ? undefined : Number(arg('limit'))
const budget = Number(arg('requests') ?? 500)
const write = process.argv.includes('--write')
const refresh = process.argv.includes('--refresh')
const fillGaps = process.argv.includes('--fill-gaps')
const source = 'PITCH_API_ACTIONS' as const
const db = new PrismaClient()

type Team = { id: string; name: string }
type League = { id: string; name: string; country_code: string; seasons: string[] }
type Fixture = {
  id: string; date?: string | null; time_utc?: string | null; home_team: Team; away_team: Team
  score_home?: number | null; score_away?: number | null
}
type PlayerGrid = {
  player: { id: string; name: string }; team: Team; side: 'home' | 'away'; actions: number; cells: number[][]
}
type Heatmaps = {
  match_id: string; grid: { length: number; width: number; frame: string }; players: PlayerGrid[]
}

function matchesFixture(local: CoverageFixture, provider: Fixture) {
  if (typeof provider.id !== 'string' || !provider.id || !provider.home_team?.name || !provider.away_team?.name ||
      provider.score_home !== local.score?.homeTeamGoals || provider.score_away !== local.score?.awayTeamGoals ||
      !sameTeam(provider.home_team.name, local.homeTeam) || !sameTeam(provider.away_team.name, local.awayTeam)) return false
  const time = Date.parse(provider.time_utc ?? '')
  return Number.isFinite(time)
    ? Math.abs(time - +local.utcDate) <= 15 * 60_000
    : provider.date === local.utcDate.toISOString().slice(0, 10)
}

function readCells(entry: PlayerGrid) {
  if (!Array.isArray(entry.cells) || !entry.cells.length) return null
  const cells = new Map<string, { x: number; y: number; count: number }>()
  let actions = 0
  for (const cell of entry.cells) {
    if (!Array.isArray(cell) || cell.length !== 3 || !cell.every(Number.isSafeInteger)) return null
    const [x, y, count] = cell
    if (x < 0 || x >= 16 || y < 0 || y >= 12 || count < 1 || count > 2147483647) return null
    const key = `${x}:${y}`
    if (cells.has(key)) return null
    cells.set(key, { x: (x + 0.5) * 100 / 16, y: (y + 0.5) * 100 / 12, count })
    actions += count
  }
  return actions === entry.actions ? cells : null
}

async function run() {
  const key = process.env.PITCH_API_KEY?.trim()
  if (!key) throw new Error('PITCH_API_KEY is required for PitchAPI')
  const season = await resolvePremierLeagueSeason(db, arg('season'), process.argv.includes('--current-season'))
  if (!Number.isSafeInteger(budget) || budget < 1 || (matchId !== undefined && (!Number.isSafeInteger(matchId) || matchId < 1)) ||
      (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))) {
    throw new Error('Specify --season=YYYY or --current-season and optionally --match=ID, --limit=N, --requests=N, --fill-gaps, --refresh and --write')
  }
  const seasonName = `${season}/${season + 1}`
  const requests = analyticsRequests(budget, 300)

  async function get<T>(path: string, params: Record<string, string> = {}) {
    const url = new URL(`/v1${path}`, 'https://api.pitchapi.dev')
    url.search = new URLSearchParams(params).toString()
    const response = await requests.request(url, { headers: { 'X-API-KEY': key! }, redirect: 'error' })
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`PitchAPI ${path} returned HTTP ${response.status}`)
    const body = await response.json() as { data?: T }
    if (!body?.data) throw new Error(`PitchAPI ${path} returned no data`)
    return body.data
  }

  const team = { select: { id: true, name: true, shortName: true } } as const
  const [seasonFixtures, roster] = await Promise.all([
    db.match.findMany({
      where: { league: { name: 'Premier League' }, season: { year: season }, status: 'FINISHED', score: { isNot: null } },
      select: { id: true, utcDate: true, rawData: true, homeTeam: team, awayTeam: team,
        score: { select: { homeTeamGoals: true, awayTeamGoals: true } } },
      orderBy: [{ utcDate: 'desc' }, { id: 'desc' }],
    }),
    db.player.findMany({ where: { teams: { some: {} } },
      select: { id: true, name: true, teams: { select: { teamId: true, from: true, to: true } } } }),
  ])
  const fixtures = seasonFixtures.filter(fixture => matchId === undefined || fixture.id === matchId)
  if (!fixtures.length && matchId !== undefined) throw new Error('No completed Premier League fixtures match these arguments')
  const covered = new Map(seasonFixtures.flatMap(fixture => {
    const saved = readMatchCoverage(fixture.rawData).pitchApiHeatmap
    return saved?.fingerprint === fixtureFingerprint(fixture) ? [[String(fixture.id), saved] as const] : []
  }))
  const checkedAt = (fixture: CoverageFixture) => Date.parse(covered.get(String(fixture.id))?.checkedAt ?? '') || 0
  const pending = fixtures.filter(fixture => {
    const saved = covered.get(String(fixture.id))
    return !saved || (refresh && !fillGaps) || (fillGaps && (saved.matchedPlayers < saved.expectedPlayers || saved.matchedPlayers === 0) &&
      (refresh || Date.now() - checkedAt(fixture) >= 24 * 60 * 60_000))
  }).sort((a, b) => checkedAt(a) - checkedAt(b))
  const summary = { season, mode: write ? 'write' : 'dry-run', finished: fixtures.length, pending: pending.length,
    matchedFixtures: 0, heatmaps: 0, unavailable: 0, players: 0, expectedPlayers: 0, cells: 0, actions: 0 }
  if (pending.length) {
    const stored = await db.playerPitchPoint.findMany({ where: { source, season },
      distinct: ['playerId', 'externalMatchId'], select: { playerId: true, externalId: true, externalMatchId: true } })
    const identities = verifiedProviderLinks(stored.flatMap(point => {
      const saved = covered.get(point.externalMatchId ?? '')
      const [match, sourceId] = point.externalId.split(':')
      return saved && match === saved.matchId && sourceId ? [{ sourceId, playerId: point.playerId }] : []
    }))
    const previousLinks = new Map<string, { playerId: number; sourceId: string }[]>()
    for (const point of stored) {
      const [match, sourceId] = point.externalId.split(':')
      if (!sourceId || covered.get(point.externalMatchId)?.matchId !== match) continue
      const existing = previousLinks.get(point.externalMatchId) ?? []
      existing.push({ playerId: point.playerId, sourceId })
      previousLinks.set(point.externalMatchId, existing)
    }
    try {
      const catalog = await get<{ leagues: League[] }>('/leagues')
      if (!Array.isArray(catalog?.leagues)) throw new Error('PitchAPI returned an invalid league catalogue')
      const league = uniqueMatch(catalog.leagues, row => row.name === 'Premier League' &&
        ['eng', 'gb', 'gb-eng', 'gbr'].includes(row.country_code?.toLowerCase()) && row.seasons?.includes(seasonName))
      if (!league?.id) throw new Error(`PitchAPI has no unique English Premier League for ${seasonName}`)
      const list = await get<{ league?: { id: string; season: string }; matches: Fixture[] }>(
        `/leagues/${encodeURIComponent(league.id)}/matches`, { season: seasonName, status: 'played' })
      if (list?.league?.id !== league.id || list.league.season !== seasonName || !Array.isArray(list.matches)) {
        throw new Error('PitchAPI returned a different competition or season')
      }

      for (const fixture of pending.slice(0, limit ?? pending.length)) {
        const previous = covered.get(String(fixture.id))
        const provider = uniqueMatch(list.matches, row => matchesFixture(fixture, row))
        if (!provider) {
          console.log(JSON.stringify({ match: fixture.id, status: 'unmatched-fixture' }))
          continue
        }
        summary.matchedFixtures++
        const heatmaps = await get<Heatmaps>(`/matches/${encodeURIComponent(provider.id)}/heatmaps`, { frame: 'acting_ltr' })
        const checkedAt = new Date().toISOString()
        if (!heatmaps || heatmaps.match_id !== provider.id || heatmaps.grid?.frame !== 'acting_ltr' ||
            heatmaps.grid.length !== 16 || heatmaps.grid.width !== 12 || !Array.isArray(heatmaps.players) || !heatmaps.players.length) {
          summary.unavailable++
          if (write && fillGaps) await saveMatchCoverage(db, fixture, { pitchApiHeatmap: {
            ...(previous ?? { fingerprint: fixtureFingerprint(fixture), matchId: provider.id, expectedPlayers: 0, matchedPlayers: 0 }), checkedAt,
          } })
          console.log(JSON.stringify({ match: fixture.id, status: 'coordinates-unavailable' }))
          continue
        }
        const links = heatmaps.players.flatMap(entry => {
          if (entry.side !== 'home' && entry.side !== 'away') return []
          const local = entry.side === 'home' ? fixture.homeTeam : fixture.awayTeam
          const remote = entry.side === 'home' ? provider.home_team : provider.away_team
          if (entry.team?.id !== remote.id || !entry.player?.id || !nameKey(entry.player?.name)) return []
          const player = resolveRosterPlayer(roster, entry.player.id, entry.player.name, local.id, fixture.utcDate, identities)
          const cells = player && readCells(entry)
          return player && cells ? [{ playerId: player.id, sourceId: entry.player.id, cells }] : []
        })
        const unique = links.filter(link => links.filter(other =>
          other.playerId === link.playerId || other.sourceId === link.sourceId).length === 1)
        const points = unique.flatMap(({ playerId, sourceId, cells }): Prisma.PlayerPitchPointCreateManyInput[] =>
          [...cells].map(([cell, point]) => ({ source, externalId: `${provider.id}:${sourceId}:${cell}`,
            externalMatchId: String(fixture.id), playerId, season, date: fixture.utcDate, ...point })))
        if (!points.length) {
          summary.unavailable++
          if (write && fillGaps) await saveMatchCoverage(db, fixture, { pitchApiHeatmap: {
            ...(previous ?? { fingerprint: fixtureFingerprint(fixture), matchId: provider.id, expectedPlayers: heatmaps.players.length, matchedPlayers: 0 }), checkedAt,
          } })
          console.log(JSON.stringify({ match: fixture.id, status: 'unmatched-players', expected: heatmaps.players.length }))
          continue
        }
        if (previous && (previous.matchedPlayers > unique.length ||
          previousLinks.get(String(fixture.id))?.some(link => !unique.some(player =>
            player.playerId === link.playerId && player.sourceId === link.sourceId)))) {
          if (write) await saveMatchCoverage(db, fixture, { pitchApiHeatmap: { ...previous, checkedAt } })
          console.log(JSON.stringify({ match: fixture.id, status: 'retained-previous-coverage', players: previous.matchedPlayers }))
          continue
        }
        if (write) {
          const committed = await db.$transaction(async tx => {
            if (!await saveMatchCoverage(tx, fixture, { pitchApiHeatmap: { fingerprint: fixtureFingerprint(fixture),
              matchId: provider.id, expectedPlayers: heatmaps.players.length, matchedPlayers: unique.length, checkedAt } })) return false
            await tx.playerPitchPoint.deleteMany({ where: { source, externalMatchId: String(fixture.id) } })
            await tx.playerPitchPoint.createMany({ data: points })
            return true
          }, { timeout: 20_000 })
          if (!committed) continue
        }
        summary.heatmaps++
        summary.players += unique.length
        summary.expectedPlayers += heatmaps.players.length
        summary.cells += points.length
        summary.actions += points.reduce((sum, point) => sum + (point.count ?? 0), 0)
        console.log(JSON.stringify({ match: fixture.id, players: unique.length, expected: heatmaps.players.length, cells: points.length }))
      }
    } catch (error) {
      if (!(error instanceof AnalyticsBudgetReached)) throw error
      console.log(`PitchAPI import paused: ${error.reason}`)
    }
  }
  console.log(JSON.stringify({ ...summary, requests: requests.count }))
}

void run().catch((error: Error) => {
  console.error(error.message)
  process.exitCode = 1
}).finally(() => db.$disconnect())
