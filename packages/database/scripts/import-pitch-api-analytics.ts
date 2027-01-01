import { createPrismaClient } from '../src/create-client'
import { type Prisma } from '@prisma/client'
import { analyticsRequests, AnalyticsBudgetReached } from '../src/analytics-requests'
import { MATCH_COVERAGE_KEY, fixtureFingerprint, hasBookingRecipient, readMatchCoverage, selectVerifiedShots, type CoverageFixture, type MatchCoverage, type RecordedShots } from '../src/match-coverage'
import { matchesPitchFixture, pitchApiClient, pitchApiEvents, type PitchEvents } from '../src/pitch-api-match-details'
import { enrichBookingPlayers, normalizePitchMetrics, normalizePitchNetworks, normalizePitchShots, normalizePitchShotTotals, type PitchAdvanced, type PitchNetworks, type PitchShots, type PitchTeamStats } from '../src/pitch-api-analytics'
import { saveMatchCoverage } from '../src/save-match-coverage'
import { nameKey, resolvePremierLeagueSeason, resolveRosterPlayer, uniqueMatch, verifiedProviderLinks } from './player-import-identity'
import { pitchRosterSelect } from './pitch-api-player-identity'

const db = createPrismaClient()
const arg = (name: string) => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3)
const write = process.argv.includes('--write')
const refresh = process.argv.includes('--refresh')
const matchIds = arg('match')?.split(',').map(Number) ?? []
const budget = Number(arg('requests') ?? 500)

function needsShotTotals(fixture: CoverageFixture, coverage: MatchCoverage, shots: RecordedShots | undefined) {
  if (!shots) return false
  const totals = coverage.statistics?.values.shots
  return totals?.home == null || totals.away == null ||
    shots.values.filter(shot => shot.teamId === fixture.homeTeam.id).length !== totals.home ||
    shots.values.filter(shot => shot.teamId === fixture.awayTeam.id).length !== totals.away
}

async function run() {
  const key = process.env.PITCH_API_KEY?.trim()
  if (!key) throw new Error('PITCH_API_KEY is required')
  if (!Number.isSafeInteger(budget) || budget < 1 || matchIds.some(id => !Number.isSafeInteger(id) || id < 1)) throw new Error('Invalid --requests or --match')
  const season = await resolvePremierLeagueSeason(db, arg('season'), process.argv.includes('--current-season'))
  const club = { select: { id: true, name: true, shortName: true } } as const
  const [fixtures, roster, pitchPoints] = await Promise.all([
    db.match.findMany({ where: { league: { name: 'Premier League' }, season: { year: season }, status: 'FINISHED', score: { isNot: null }, ...(matchIds.length && { id: { in: matchIds } }) },
      select: { id: true, utcDate: true, rawData: true, homeTeam: club, awayTeam: club, score: { select: { homeTeamGoals: true, awayTeamGoals: true } } },
      orderBy: [{ utcDate: 'desc' }, { id: 'desc' }] }),
    db.player.findMany({ where: { teams: { some: {} } }, select: pitchRosterSelect }),
    db.playerPitchPoint.findMany({ where: { source: 'PITCH_API_ACTIONS', season }, distinct: ['playerId', 'externalMatchId'],
      select: { playerId: true, externalMatchId: true, externalId: true } }),
  ])
  const identities = verifiedProviderLinks(roster.flatMap(player => [
    ...(player.pitchApiId ? [{ sourceId: player.pitchApiId, playerId: player.id }] : []),
    ...player.pitchApiAliases.map(alias => ({ sourceId: alias.sourceId, playerId: player.id })),
  ]))
  const byId = new Map(roster.map(player => [player.id, player]))
  const pointsByFixture = new Map<string, typeof pitchPoints>()
  for (const point of pitchPoints) {
    const group = pointsByFixture.get(point.externalMatchId) ?? []
    group.push(point)
    pointsByFixture.set(point.externalMatchId, group)
  }
  const pending = fixtures.filter(match => {
    const coverage = readMatchCoverage(match.rawData)
    const fingerprint = fixtureFingerprint(match)
    const check = coverage.pitchApiAnalyticsCheck
    const tactics = coverage.pitchApiTactics
    const shots = selectVerifiedShots(match)
    const complete = tactics?.fingerprint === fingerprint && tactics.teams.length === 2 && tactics.teams.every(team => team.metrics && team.passingNetwork) &&
      coverage.pitchApiShots?.fingerprint === fingerprint && shots?.values.every(shot => shot.playerId !== null && shot.xG !== null) &&
      (!needsShotTotals(match, coverage, shots) || coverage.pitchApiShotTotals?.fingerprint === fingerprint) &&
      !coverage.events?.values.some(event => event.eventType === 'booking' && !hasBookingRecipient(event))
    if (refresh || matchIds.length) return true
    return !complete && (check?.fingerprint !== fingerprint || Date.now() - Date.parse(check.checkedAt) >= 86_400_000)
  })
  const requests = analyticsRequests(budget, 300)
  const pitchApi = pitchApiClient(key, requests.request)
  const summary = { season, mode: write ? 'write' : 'dry-run', finished: fixtures.length, pending: pending.length, processed: 0,
    tactics: 0, networks: 0, shotMaps: 0, linkedShots: 0, namedBookings: 0, unresolved: 0 }
  try {
    if (!pending.length) return
    const catalogue = await pitchApi.premierLeagueFixtures(season)
    for (const fixture of pending) {
      const provider = uniqueMatch(catalogue, row => matchesPitchFixture(fixture, row))
      if (!provider) { summary.unresolved++; continue }
      const fingerprint = fixtureFingerprint(fixture)
      const previous = readMatchCoverage(fixture.rawData)
      const saved = previous.pitchApiTactics?.fingerprint === fingerprint ? previous.pitchApiTactics : undefined
      const path = `/matches/${encodeURIComponent(provider.id)}`
      const networks = normalizePitchNetworks(fixture, provider,
        !refresh && saved?.teams.every(team => team.passingNetwork) ? null : await pitchApi.get<PitchNetworks>(`${path}/advanced/network`))
      const metrics = normalizePitchMetrics(fixture, provider,
        !refresh && saved?.teams.every(team => team.metrics) ? null : await pitchApi.get<PitchAdvanced>(`${path}/advanced`))
      const teams = [fixture.homeTeam.id, fixture.awayTeam.id].map(teamId => ({ teamId,
        passingNetwork: networks.get(teamId) ?? saved?.teams.find(team => team.teamId === teamId)?.passingNetwork ?? null,
        metrics: metrics.get(teamId) ?? saved?.teams.find(team => team.teamId === teamId)?.metrics ?? null,
      }))
      const proven = previous.pitchApiHeatmap?.fingerprint === fingerprint && previous.pitchApiHeatmap.matchId === provider.id
        ? (pointsByFixture.get(String(fixture.id)) ?? []) : []
      const fixtureLinks = verifiedProviderLinks(proven.flatMap(point => {
        const [matchId, sourceId] = point.externalId.split(':')
        return matchId === provider.id && sourceId ? [{ sourceId, playerId: point.playerId }] : []
      }))
      const playerLookup = (player: { id: string; name: string }, teamId: number) => {
        const known = fixtureLinks.get(player.id)
        if (known != null) return known
        return resolveRosterPlayer(roster, player.id, player.name, teamId, fixture.utcDate, identities)?.id
      }
      const pitchShots = !refresh && previous.pitchApiShots?.fingerprint === fingerprint ? previous.pitchApiShots
        : normalizePitchShots(fixture, provider, await pitchApi.get<PitchShots>(`${path}/shots`), playerLookup, previous.events?.values)
      const selected = selectVerifiedShots({ ...fixture, rawData: { [MATCH_COVERAGE_KEY]: { ...previous, pitchApiShots: pitchShots } } })
      const needsTotals = needsShotTotals(fixture, previous, selected)
      const pitchTotals = needsTotals && (refresh || previous.pitchApiShotTotals?.fingerprint !== fingerprint)
        ? normalizePitchShotTotals(fixture, provider, await pitchApi.get<PitchTeamStats>(`${path}/stats`)) : undefined
      const incoming = previous.events?.values.some(event => event.eventType === 'booking' && !hasBookingRecipient(event))
        ? pitchApiEvents(fixture, provider, await pitchApi.get<PitchEvents>(`${path}/events`)).events?.values ?? [] : []
      const patch: MatchCoverage = { pitchApiTactics: { fingerprint, matchId: provider.id, teams },
        pitchApiAnalyticsCheck: { fingerprint, checkedAt: new Date().toISOString() }, ...(pitchShots && { pitchApiShots: pitchShots }),
        ...(pitchTotals && { pitchApiShotTotals: pitchTotals }) }
      // Resolve existing shot identities only against observed appearances in this fixture and club.
      function reconcile(current: MatchCoverage) {
        const original = current.shots
        const mapped = pitchShots?.values.filter(shot => shot.playerId !== null) ?? []
        const points: Prisma.PlayerPitchPointCreateManyInput[] = []
        let linked = 0
        let named = 0
        const extra: MatchCoverage = {}
        if (original?.fingerprint === fingerprint && original.source !== 'pitch-api-shots') {
          const unlinked = { ...original.unlinkedPlayerIds }
          const values = original.values.map(shot => {
            if (shot.playerId !== null) return shot
            const box = current.soccerDataBoxScore?.fingerprint === fingerprint ? current.soccerDataBoxScore.players : []
            const direct = box.find(row => row.sourceId === unlinked[shot.id] && row.teamId === shot.teamId)
            const matches = new Set(mapped.filter(candidate => candidate.teamId === shot.teamId && nameKey(candidate.player) === nameKey(shot.player)).map(candidate => candidate.playerId!))
            for (const appearance of box.filter(row => row.teamId === shot.teamId)) {
              const player = byId.get(appearance.playerId)
              if (player && [player.name, ...player.pitchApiAliases.map(alias => alias.name)].some(name => nameKey(name) === nameKey(shot.player))) matches.add(player.id)
            }
            const id = direct?.playerId ?? (matches.size === 1 ? [...matches][0] : undefined)
            if (!id) return shot
            linked++
            delete unlinked[shot.id]
            points.push({ source: original.source === 'understat-shots' ? 'UNDERSTAT_SHOTS' : 'SOCCER_DATA_SHOTS', externalId: shot.id,
              externalMatchId: String(fixture.id), playerId: id, season, date: fixture.utcDate, x: shot.x, y: shot.y, xG: shot.xG })
            return { ...shot, playerId: id }
          })
          if (linked) extra.shots = { ...original, values, unlinkedPlayerIds: unlinked } as RecordedShots
        }
        if (current.events && incoming.length) {
          const values = enrichBookingPlayers(current.events.values, incoming)
          named = values.filter((event, index) => event !== current.events!.values[index]).length
          if (named) extra.events = { ...current.events, values }
        }
        return { extra, points, linked, named }
      }
      const changes = write ? await db.$transaction(async tx => {
        const [row] = await tx.$queryRaw<{ rawData: unknown }[]>`SELECT "rawData" FROM matches WHERE id = ${fixture.id} FOR UPDATE`
        const result = reconcile(readMatchCoverage(row?.rawData))
        if (!await saveMatchCoverage(tx, fixture, { ...patch, ...result.extra })) return null
        if (result.points.length) await tx.playerPitchPoint.createMany({ data: result.points, skipDuplicates: true })
        return result
      }) : reconcile(previous)
      if (!changes) { summary.unresolved++; continue }
      summary.processed++
      summary.tactics += Number(teams.every(team => !!team.metrics))
      summary.networks += Number(teams.every(team => !!team.passingNetwork))
      summary.shotMaps += Number(!!pitchShots)
      summary.linkedShots += changes.linked
      summary.namedBookings += changes.named
      console.log(JSON.stringify({ match: fixture.id, metrics: teams.map(team => !!team.metrics), networks: teams.map(team => team.passingNetwork?.nodes.length ?? 0), shots: pitchShots?.values.length ?? 0, linked: changes.linked, bookings: changes.named }))
    }
  } catch (error) {
    if (!(error instanceof AnalyticsBudgetReached)) throw error
    console.log(`PitchAPI analytics paused: ${error.reason}`)
  } finally {
    console.log(JSON.stringify({ ...summary, requests: requests.count }))
  }
}

void run().catch(error => { console.error(error instanceof Error ? error.message : 'Analytics import failed'); process.exitCode = 1 }).finally(() => db.$disconnect())
