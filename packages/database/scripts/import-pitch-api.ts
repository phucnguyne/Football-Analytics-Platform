import { createPrismaClient } from '../src/create-client'
import { type Prisma } from '@prisma/client'
import { analyticsRequests, AnalyticsBudgetReached } from '../src/analytics-requests'
import { fixtureFingerprint, readMatchCoverage, type CoverageFixture } from '../src/match-coverage'
import { matchesPitchFixture, pitchApiClient, pitchApiLineups, type PitchLineups, type PitchTeam } from '../src/pitch-api-match-details'
import { saveMatchCoverage } from '../src/save-match-coverage'
import { nameKey, resolvePremierLeagueSeason, resolveRosterPlayer, uniqueMatch, verifiedProviderLinks } from './player-import-identity'
import { pitchLineupNameMatches, pitchRosterSelect, possibleExistingPlayer, recordPitchAppearance, registerPitchIdentity, verifiedPitchProfile, type PitchPlayerProfile } from './pitch-api-player-identity'

const arg = (key: string) => process.argv.find(value => value.startsWith(`--${key}=`))?.slice(key.length + 3)
const matchId = arg('match') === undefined ? undefined : Number(arg('match'))
const limit = arg('limit') === undefined ? undefined : Number(arg('limit'))
const budget = Number(arg('requests') ?? 500)
const write = process.argv.includes('--write')
const refresh = process.argv.includes('--refresh')
const fillGaps = process.argv.includes('--fill-gaps')
const source = 'PITCH_API_ACTIONS' as const
const db = createPrismaClient()

type PlayerGrid = {
  player: { id: string; name: string }; team: PitchTeam; side: 'home' | 'away'; actions: number; cells: number[][]
}
type Heatmaps = {
  match_id: string; grid: { length: number; width: number; frame: string }; players: PlayerGrid[]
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
  const requests = analyticsRequests(budget, 300)
  const pitchApi = pitchApiClient(key, requests.request)

  const team = { select: { id: true, name: true, shortName: true } } as const
  const [seasonFixtures, roster, currentSeason] = await Promise.all([
    db.match.findMany({
      where: { league: { name: 'Premier League' }, season: { year: season }, status: 'FINISHED', score: { isNot: null } },
      select: { id: true, utcDate: true, rawData: true, homeTeam: team, awayTeam: team,
        score: { select: { homeTeamGoals: true, awayTeamGoals: true } } },
      orderBy: [{ utcDate: 'desc' }, { id: 'desc' }],
    }),
    db.player.findMany({ where: { teams: { some: {} } }, select: pitchRosterSelect }),
    db.season.findFirst({ where: { year: season, isCurrent: true, league: { name: 'Premier League' } }, select: { id: true } }),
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
    matchedFixtures: 0, heatmaps: 0, unavailable: 0, players: 0, expectedPlayers: 0, cells: 0, actions: 0, pitchIdentities: 0 }
  if (pending.length) {
    const stored = await db.playerPitchPoint.findMany({ where: { source, season },
      distinct: ['playerId', 'externalMatchId'], select: { playerId: true, externalId: true, externalMatchId: true } })
    const identities = verifiedProviderLinks([...stored.flatMap(point => {
      const saved = covered.get(point.externalMatchId ?? '')
      const [match, sourceId] = point.externalId.split(':')
      return saved && match === saved.matchId && sourceId ? [{ sourceId, playerId: point.playerId }] : []
    }), ...roster.flatMap(player => [
      ...(player.pitchApiId ? [{ sourceId: player.pitchApiId, playerId: player.id }] : []),
      ...player.pitchApiAliases.map(alias => ({ sourceId: alias.sourceId, playerId: player.id })),
    ])])
    const previousLinks = new Map<string, { playerId: number; sourceId: string }[]>()
    for (const point of stored) {
      const [match, sourceId] = point.externalId.split(':')
      if (!sourceId || covered.get(point.externalMatchId)?.matchId !== match) continue
      const existing = previousLinks.get(point.externalMatchId) ?? []
      existing.push({ playerId: point.playerId, sourceId })
      previousLinks.set(point.externalMatchId, existing)
    }
    try {
      const list = await pitchApi.premierLeagueFixtures(season)

      for (const fixture of pending.slice(0, limit ?? pending.length)) {
        const previous = covered.get(String(fixture.id))
        const provider = uniqueMatch(list, row => matchesPitchFixture(fixture, row))
        if (!provider) {
          console.log(JSON.stringify({ match: fixture.id, status: 'unmatched-fixture' }))
          continue
        }
        summary.matchedFixtures++
        const heatmaps = await pitchApi.get<Heatmaps>(`/matches/${encodeURIComponent(provider.id)}/heatmaps`, { frame: 'acting_ltr' })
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
        const entries = heatmaps.players.flatMap(entry => {
          if (entry.side !== 'home' && entry.side !== 'away') return []
          const local = entry.side === 'home' ? fixture.homeTeam : fixture.awayTeam
          const remote = entry.side === 'home' ? provider.home_team : provider.away_team
          if (entry.team?.id !== remote.id || !entry.player?.id || !nameKey(entry.player?.name) ||
            heatmaps.players.filter(row => row.player?.id === entry.player.id).length !== 1) return []
          const cells = readCells(entry)
          return cells ? [{ entry, teamId: local.id, cells }] : []
        })
        const links: { playerId: number; sourceId: string; teamId: number; cells: NonNullable<ReturnType<typeof readCells>> }[] = []
        let confirmed: ReturnType<typeof pitchApiLineups>['lineups'] | undefined
        let checkedLineups = false
        for (const { entry, teamId, cells } of entries) {
          const sourceId = entry.player.id
          let player = resolveRosterPlayer(roster, sourceId, entry.player.name, teamId, fixture.utcDate, identities)
          if (!player && !identities.has(sourceId) && !possibleExistingPlayer(roster, entry.player.name, teamId)) {
            if (!checkedLineups) {
              const payload = await pitchApi.get<PitchLineups>(`/matches/${encodeURIComponent(provider.id)}/lineups`)
              confirmed = pitchApiLineups(fixture, provider, payload).lineups
              checkedLineups = true
            }
            const side = confirmed?.values.find(row => row.teamId === teamId)
            const lineupPlayers = [...(side?.players ?? []), ...(side?.bench ?? [])]
            const lineup = lineupPlayers.find(row => row.id === sourceId && nameKey(row.name) === nameKey(entry.player.name)) ??
              uniqueMatch(lineupPlayers, row => typeof row.id === 'string' && pitchLineupNameMatches(entry.player.name, row.name))
            if (lineup?.id != null) {
              const profile = await pitchApi.get<PitchPlayerProfile>(`/players/${encodeURIComponent(sourceId)}`)
              const alternative = typeof lineup.id === 'string' && lineup.id !== sourceId
                ? await pitchApi.get<PitchPlayerProfile>(`/players/${encodeURIComponent(lineup.id)}`) : undefined
              const verified = verifiedPitchProfile(sourceId, entry.player.name, profile, { ...lineup, id: lineup.id }, alternative)
              if (verified) {
                if (write) {
                  player = await registerPitchIdentity(db, fixture, teamId, verified, !!currentSeason)
                  if (player) {
                    const existing = roster.findIndex(row => row.id === player!.id)
                    if (existing < 0) roster.push(player)
                    else roster[existing] = player
                    identities.set(sourceId, player.id)
                    for (const alias of player.pitchApiAliases) identities.set(alias.sourceId, player.id)
                    summary.pitchIdentities++
                  }
                } else summary.pitchIdentities++
              }
            }
          }
          if (player) links.push({ playerId: player.id, sourceId, teamId, cells })
        }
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
          const sourcePlayers = unique.filter(link => roster.some(player => player.id === link.playerId && player.pitchApiId && player.footballDataId === null))
          const committed = await db.$transaction(async tx => {
            if (sourcePlayers.length) await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(1725304)`
            if (!await saveMatchCoverage(tx, fixture, { pitchApiHeatmap: { fingerprint: fixtureFingerprint(fixture),
              matchId: provider.id, expectedPlayers: heatmaps.players.length, matchedPlayers: unique.length, checkedAt } })) return false
            await tx.playerPitchPoint.deleteMany({ where: { source, externalMatchId: String(fixture.id) } })
            await tx.playerPitchPoint.createMany({ data: points })
            for (const link of sourcePlayers) {
              const player = await tx.player.findUnique({ where: { id: link.playerId }, select: pitchRosterSelect })
              if (player) await recordPitchAppearance(tx, player, link.teamId, fixture.utcDate, !!currentSeason)
            }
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
