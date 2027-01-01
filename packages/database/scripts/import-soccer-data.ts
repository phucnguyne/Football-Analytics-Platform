import { createPrismaClient } from '../src/create-client'
import { type Prisma } from '@prisma/client'
import { analyticsRequests, AnalyticsBudgetReached } from '../src/analytics-requests'
import { fixtureFingerprint, readMatchCoverage, sameTeam, type CoverageFixture, type CoverageShot, type MatchCoverage } from '../src/match-coverage'
import { saveMatchCoverage } from '../src/save-match-coverage'
import { nameKey, providerNumber, resolvePremierLeagueSeason, resolveRosterPlayer, uniqueMatch, verifiedProviderLinks } from './player-import-identity'

const arg = (key: string) => process.argv.find((value) => value.startsWith(`--${key}=`))?.slice(key.length + 3)
const singleMatch = arg('match') === undefined ? undefined : Number(arg('match'))
const matchday = arg('matchday') === undefined ? undefined : Number(arg('matchday'))
const budget = Number(arg('requests') ?? 45)
const interval = Number(arg('interval-ms') ?? 6700)
const write = process.argv.includes('--write')
const touches = process.argv.includes('--touches')
const missingShotMaps = process.argv.includes('--missing-shot-maps')
const missingBoxScores = process.argv.includes('--missing-box-scores')
const shotMapsOnly = process.argv.includes('--shot-maps-only')
const skipShotMaps = process.argv.includes('--skip-shot-maps')
const fillGaps = process.argv.includes('--fill-gaps')
const retryIncomplete = process.argv.includes('--retry-incomplete')
const competition = 'competition_705uv6jm8myn'
const db = createPrismaClient()
const club = { select: { id: true, name: true, shortName: true } } as const

type ProviderTeam = { id: string; name: string; side?: string }
type ProviderMatch = {
  id: string; competition_id: string; season_id: string; status: string; utc_date: string
  home_team: ProviderTeam; away_team: ProviderTeam; score: { home: number | null; away: number | null }
}
type BoxRow = {
  player_id: string; player_name: string; team_id: string; position: string; played: boolean; minutes_played: number; rating: number | null
  passing?: Record<string, number | null>; shooting?: Record<string, number | null>; defending?: Record<string, number | null>
  duels?: Record<string, number | null>; goalkeeping?: Record<string, number | null>; general?: Record<string, number | null>
}
type ProviderShot = {
  id: string; player_id: string; player_name: string; team_id: string; x: number; y: number
  minute: number; result: string; expected_goals: number | null; is_goal: boolean; goal_type: string | null
}
type TouchMap = { match_id: string; player: { id: string }; team: ProviderTeam; points: { x: number; y: number }[] }
type PlayerLink = { sourceId: string; playerId: number; teamId: number }
type ShotCoverage = NonNullable<MatchCoverage['shots']>

function matchingFixture(fixture: CoverageFixture, remote: ProviderMatch, seasonId: string) {
  return remote.competition_id === competition && remote.season_id === seasonId && remote.status === 'finished' &&
    typeof remote.id === 'string' && remote.score?.home === fixture.score?.homeTeamGoals &&
    remote.score?.away === fixture.score?.awayTeamGoals && sameTeam(remote.home_team.name, fixture.homeTeam) &&
    sameTeam(remote.away_team.name, fixture.awayTeam) && Math.abs(Date.parse(remote.utc_date) - +fixture.utcDate) <= 15 * 60_000
}

function boxMetrics(row: BoxRow) {
  const int = (value: unknown) => providerNumber(value, { max: 2000, integer: true })
  return {
    rating: providerNumber(row.rating, { max: 10 }), goals: int(row.shooting?.goals), assists: int(row.passing?.assists),
    saves: row.position === 'G' ? int(row.goalkeeping?.saves) : null,
    shots: int(row.shooting?.total_shots), shotsOnTarget: int(row.shooting?.shots_on_target),
    passes: int(row.passing?.total_passes), passesCompleted: int(row.passing?.accurate_passes), keyPasses: int(row.passing?.key_passes),
    tackles: int(row.defending?.tackles), interceptions: int(row.defending?.interceptions), clearances: int(row.defending?.clearances),
    recoveries: int(row.defending?.ball_recoveries), aerialDuelsWon: int(row.duels?.aerial_won), touches: int(row.general?.touches),
    xG: providerNumber(row.shooting?.expected_goals), xA: providerNumber(row.shooting?.expected_assists),
  }
}

async function run() {
  const key = process.env.SOCCER_DATA_CO_API_KEY?.trim()
  if (!key) throw new Error('SOCCER_DATA_CO_API_KEY is required for api.soccer-data.co')
  const season = await resolvePremierLeagueSeason(db, arg('season'), process.argv.includes('--current-season'))
  if (touches && shotMapsOnly) throw new Error('--shot-maps-only cannot be combined with --touches')
  if (skipShotMaps && shotMapsOnly) throw new Error('--skip-shot-maps cannot be combined with --shot-maps-only')
  if (missingBoxScores && shotMapsOnly) throw new Error('--missing-box-scores cannot be combined with --shot-maps-only')
  if (!Number.isSafeInteger(budget) || budget < 1 ||
    !Number.isSafeInteger(interval) || interval < 1000 || (singleMatch !== undefined && (!Number.isSafeInteger(singleMatch) || singleMatch < 1)) ||
    (matchday !== undefined && (!Number.isSafeInteger(matchday) || matchday < 1 || matchday > 38))) {
    throw new Error('Specify --season=YYYY or --current-season, optionally --match=ID, --matchday=N, --requests=N, --interval-ms=N, --fill-gaps, --retry-incomplete, --touches, --missing-shot-maps, --missing-box-scores, --shot-maps-only, --skip-shot-maps and --write')
  }
  const requests = analyticsRequests(budget, interval)
  async function fetchData<T>(path: string, params: Record<string, string> = {}, allowMissing = false): Promise<T | null> {
    const url = new URL(`/v1${path}`, 'https://api.soccer-data.co')
    url.search = new URLSearchParams(params).toString()
    const response = await requests.request(url, { headers: { 'X-Api-Key': key! }, redirect: 'error' })
    if (allowMissing && response.status === 404) return null
    if (!response.ok) throw new Error(`Soccer Data ${path} HTTP ${response.status}`)
    return response.json() as Promise<T>
  }

  async function storeShots(fixture: CoverageFixture, shots: ShotCoverage) {
    if (!write) return true
    const points = shots.values.flatMap((shot): Prisma.PlayerPitchPointCreateManyInput[] => shot.playerId ? [{
      source: 'SOCCER_DATA_SHOTS', externalId: shot.id, externalMatchId: String(fixture.id), playerId: shot.playerId,
      season, date: fixture.utcDate, x: shot.x, y: shot.y, xG: shot.xG,
    }] : [])
    return db.$transaction(async (tx) => {
      if (!await saveMatchCoverage(tx, fixture, { shots })) return false
      if (points.length) await tx.playerPitchPoint.createMany({ data: points, skipDuplicates: true })
      return true
    })
  }

  const seasonFixtures = await db.match.findMany({
    where: { league: { name: 'Premier League' }, season: { year: season },
      status: 'FINISHED', score: { isNot: null } },
    select: { id: true, matchday: true, utcDate: true, rawData: true, homeTeam: club, awayTeam: club,
      score: { select: { homeTeamGoals: true, awayTeamGoals: true } } },
    orderBy: [{ utcDate: 'desc' }, { id: 'desc' }],
  })
  const matches = seasonFixtures.filter(match => (!singleMatch || match.id === singleMatch) && (!matchday || match.matchday === matchday))
  if (!matches.length && (singleMatch || matchday)) throw new Error('No completed Premier League fixtures match these arguments')
  const retryBefore = Date.now() - 24 * 60 * 60_000
  const pendingChecks = (match: typeof matches[number]) => {
    const { shots, soccerDataBoxScore } = readMatchCoverage(match.rawData)
    const fingerprint = fixtureFingerprint(match)
    const saved = soccerDataBoxScore?.fingerprint === fingerprint ? soccerDataBoxScore : undefined
    const boxChecked = Date.parse(saved?.checkedAt ?? '') || 0
    const shotCheck = readMatchCoverage(match.rawData).soccerDataShotMapCheck
    const shotChecked = shotCheck?.fingerprint === fingerprint ? Date.parse(shotCheck.checkedAt) || 0 : 0
    const hasShots = !!shots?.values.length && shots.fingerprint === fingerprint
    return { box: !shotMapsOnly && (!saved || (!saved.complete && (retryIncomplete || boxChecked <= retryBefore))),
      shots: !skipShotMaps && !hasShots && (retryIncomplete || shotChecked <= retryBefore), boxChecked, shotChecked, hasShots, saved }
  }
  const fixtures = matches.filter(match => {
    const checks = pendingChecks(match)
    return (!missingShotMaps || !checks.hasShots) && (!missingBoxScores || !checks.saved?.players.length) &&
      (!fillGaps || checks.box || checks.shots)
  })
  if (fillGaps) {
    const priority = (match: typeof matches[number]) => {
      const checks = pendingChecks(match)
      return Math.min(checks.box ? checks.boxChecked : Infinity, checks.shots ? checks.shotChecked : Infinity)
    }
    fixtures.sort((a, b) => priority(a) - priority(b))
  }
  if (!fixtures.length) {
    console.log('No selected fixtures are due for the requested coverage')
    return
  }
  const roster = shotMapsOnly ? [] : await db.player.findMany({
    where: { teams: { some: {} } },
    select: { id: true, name: true, pitchApiAliases: { select: { sourceId: true, name: true } },
      teams: { select: { teamId: true, from: true, to: true } } },
  })
  const identities = verifiedProviderLinks(seasonFixtures.flatMap(fixture => {
    const saved = readMatchCoverage(fixture.rawData).soccerDataBoxScore
    return saved?.fingerprint === fixtureFingerprint(fixture) ? saved.players : []
  }))
  const count = { fixtures: fixtures.length, verified: 0, boxScores: 0, appearances: 0, shotMaps: 0, playerTouchMaps: 0, unresolved: 0 }

  try {
    const seasons = await fetchData<{ data: { id: string; start_year: number; end_year: number }[] }>(`/competitions/${competition}/seasons`)
    const current = uniqueMatch(seasons?.data ?? [], (row) => row.start_year === season && row.end_year === season + 1)
    if (!current) throw new Error(`Soccer Data has no unique Premier League season for ${season}`)
    const remote: ProviderMatch[] = []
    for (let page = 1; page <= 4; page++) {
      const list = await fetchData<{ data: ProviderMatch[] }>('/matches', {
        competition_id: competition, season_id: current.id, status: 'finished', per_page: '100', page: String(page),
        ...(matchday && !singleMatch ? { matchday: String(matchday) } : {}),
        ...(singleMatch ? { date_from: fixtures[0].utcDate.toISOString().slice(0, 10), date_to: fixtures[0].utcDate.toISOString().slice(0, 10) } : {}),
      })
      if (!Array.isArray(list?.data)) throw new Error('Soccer Data returned an invalid fixture list')
      remote.push(...list.data)
      if (list.data.length < 100) break
    }
    const pendingTouches: { fixture: CoverageFixture; provider: ProviderMatch; players: PlayerLink[]; unavailable: Record<string, string> }[] = []
    for (const fixture of fixtures) {
      const provider = uniqueMatch(remote, row => matchingFixture(fixture, row, current.id))
      if (!provider) continue
      count.verified++
      const coverage = readMatchCoverage(fixture.rawData)
      const fingerprint = fixtureFingerprint(fixture)
      const previous = coverage.soccerDataBoxScore
      const saved = previous?.fingerprint === fingerprint ? previous : undefined
      const checks = pendingChecks(fixture)
      const needsBox = checks.box
      const teams = new Map([[provider.home_team.id, fixture.homeTeam.id], [provider.away_team.id, fixture.awayTeam.id]])
      let players = saved?.players ?? []
      if (!shotMapsOnly && needsBox) {
        const box = await fetchData<{ data: BoxRow[] }>(`/matches/${encodeURIComponent(provider.id)}/player-stats`, {}, true)
        if (Array.isArray(box?.data)) {
          const expected = box.data.filter((row) => row.played === true && providerNumber(row.minutes_played, { integer: true, max: 130 }))
          const matched = expected.flatMap((row) => {
            const teamId = teams.get(row.team_id)
            if (teamId === undefined || !row.player_id || !nameKey(row.player_name)) return []
            const person = resolveRosterPlayer(roster, row.player_id, row.player_name, teamId, fixture.utcDate, identities)
            return person ? [{ link: { sourceId: row.player_id, playerId: person.id, teamId }, row }] : []
          })
          const unique = matched.filter(({ link }) => matched.filter(other => other.link.playerId === link.playerId || other.link.sourceId === link.sourceId).length === 1)
          const resolved = unique.map(({ link }) => link)
          count.unresolved += expected.length - unique.length
          // A partial retry must preserve every existing verified appearance.
          if (resolved.length && (!saved || saved.players.every(link => resolved.some(player =>
            player.sourceId === link.sourceId && player.playerId === link.playerId && player.teamId === link.teamId)))) {
            players = resolved
            const complete = players.length === expected.length && [fixture.homeTeam.id, fixture.awayTeam.id]
              .every((teamId) => players.filter((player) => player.teamId === teamId).length >= 11)
            if (write) {
              const committed = await db.$transaction(async (tx) => {
                if (!await saveMatchCoverage(tx, fixture, { soccerDataBoxScore: {
                  fingerprint, expected: expected.length, checkedAt: new Date().toISOString(), complete, players,
                } })) return false
                await tx.soccerDataPlayerMatchStat.deleteMany({ where: { matchId: fixture.id,
                  playerId: { notIn: players.map(player => player.playerId) } } })
                for (const { link, row } of unique) {
                  const data = { matchId: fixture.id, playerId: link.playerId, teamId: link.teamId,
                    minutes: row.minutes_played, ...boxMetrics(row) }
                  await tx.soccerDataPlayerMatchStat.upsert({ where: { matchId_playerId: {
                    matchId: fixture.id, playerId: link.playerId,
                  } }, create: data, update: data })
                }
                return true
              }, { timeout: 20_000 })
              if (!committed) continue
            }
            count.boxScores++
            count.appearances += players.length
          } else if (write) {
            await saveMatchCoverage(db, fixture, { soccerDataBoxScore: {
              ...(saved ?? { fingerprint, expected: expected.length, complete: false, players: [] }), checkedAt: new Date().toISOString(),
            } })
          }
        } else if (write && fillGaps) {
          await saveMatchCoverage(db, fixture, { soccerDataBoxScore: {
            ...(saved ?? { fingerprint, expected: 0, complete: false, players: [] }), checkedAt: new Date().toISOString(),
          } })
        }
      }
      const savedShots = coverage.shots?.fingerprint === fingerprint && coverage.shots.source === 'soccer-data-shots'
        ? coverage.shots : undefined
      if (savedShots?.values.length && savedShots.unlinkedPlayerIds && players.length) {
        const unlinked = new Map(Object.entries(savedShots.unlinkedPlayerIds))
        const values = savedShots.values.map((shot) => {
          const sourceId = unlinked.get(shot.id)
          if (shot.playerId !== null || !sourceId) return shot
          const player = players.find((entry) => entry.sourceId === sourceId && entry.teamId === shot.teamId)
          if (!player) return shot
          unlinked.delete(shot.id)
          return { ...shot, playerId: player.playerId }
        })
        if (unlinked.size < Object.keys(savedShots.unlinkedPlayerIds).length) {
          await storeShots(fixture, { ...savedShots, values, unlinkedPlayerIds: Object.fromEntries(unlinked) })
        }
      }
      if (!skipShotMaps && !savedShots?.values.length && (!fillGaps || checks.shots)) {
        const response = await fetchData<{ match_id: string; event: { home_team_id: string; away_team_id: string }; data: ProviderShot[];
          meta: { is_final: boolean } }>(`/matches/${encodeURIComponent(provider.id)}/shotmap`, {}, true)
        if (response?.match_id === provider.id && response.event?.home_team_id === provider.home_team.id &&
          response.event.away_team_id === provider.away_team.id && response.meta?.is_final === true && Array.isArray(response.data)) {
          const shots = new Map<string, CoverageShot>()
          const unlinkedPlayerIds = new Map<string, string>()
          for (const row of response.data) {
            const teamId = teams.get(row.team_id)
            const x = providerNumber(row.x, { max: 100 }); const y = providerNumber(row.y, { max: 100 })
            const minute = providerNumber(row.minute, { max: 130, integer: true })
            if (teamId === undefined || !row.id || !row.player_name || !row.result || x === null || y === null || minute === null) continue
            const player = players.find((entry) => entry.sourceId === row.player_id && entry.teamId === teamId)
            if (!player && typeof row.player_id === 'string' && row.player_id) unlinkedPlayerIds.set(row.id, row.player_id)
            shots.set(row.id, { id: row.id, teamId, player: row.player_name, playerId: player?.playerId ?? null,
              x: 100 - x, y, minute, xG: providerNumber(row.expected_goals, { max: 1 }),
              outcome: row.is_goal ? 'Goal' : row.result })
          }
          if (shots.size && shots.size === response.data.length && await storeShots(fixture, {
            source: 'soccer-data-shots', fingerprint, values: [...shots.values()],
            ...(unlinkedPlayerIds.size && { unlinkedPlayerIds: Object.fromEntries(unlinkedPlayerIds) }),
          })) count.shotMaps++
        }
        if (write && fillGaps) await saveMatchCoverage(db, fixture, { soccerDataShotMapCheck: { fingerprint, checkedAt: new Date().toISOString() } })
      }
      if (touches && players.length) pendingTouches.push({ fixture, provider, players,
        unavailable: coverage.soccerDataTouchChecks?.fingerprint === fingerprint ? coverage.soccerDataTouchChecks.unavailable : {},
      })
      console.log(`Match ${fixture.id}: ${players.length} verified player links`)
    }
    for (const { fixture, provider, players, unavailable } of pendingTouches) {
      const fingerprint = fixtureFingerprint(fixture)
      const existing = write ? await db.playerPitchPoint.findMany({ where: { source: 'SOCCER_DATA_TOUCHES', externalMatchId: String(fixture.id),
        playerId: { in: players.map(player => player.playerId) } }, distinct: ['playerId'], select: { playerId: true } }) : []
      const imported = new Set(existing.map(({ playerId }) => playerId))
      for (const player of players) {
        if (imported.has(player.playerId) || Date.now() - Date.parse(unavailable[player.playerId] ?? '') < 24 * 60 * 60_000) continue
        const side = player.teamId === fixture.homeTeam.id ? provider.home_team : provider.away_team
        const map = await fetchData<{ data: TouchMap }>(`/matches/${encodeURIComponent(provider.id)}/players/${encodeURIComponent(player.sourceId)}/heatmap`, {}, true)
        if (!map && write) {
          unavailable[player.playerId] = new Date().toISOString()
          await saveMatchCoverage(db, fixture, { soccerDataTouchChecks: { fingerprint, unavailable } })
        }
        const entry = map?.data
        if (!entry || entry.match_id !== provider.id || entry.player?.id !== player.sourceId || entry.team?.id !== side.id || !Array.isArray(entry.points)) continue
        const points = entry.points.flatMap(({ x, y }, index): Prisma.PlayerPitchPointCreateManyInput[] =>
          providerNumber(x, { max: 100 }) === null || providerNumber(y, { max: 100 }) === null ? [] : [{
            source: 'SOCCER_DATA_TOUCHES', externalId: `${provider.id}:${player.sourceId}:${index}`, externalMatchId: String(fixture.id),
            playerId: player.playerId, season, date: fixture.utcDate, x, y,
          }])
        if (!points.length || points.length !== entry.points.length) continue
        if (write && !await db.$transaction(async (tx) => {
          if (!await saveMatchCoverage(tx, fixture, { soccerDataTouchChecks: { fingerprint, unavailable } })) return false
          await tx.playerPitchPoint.createMany({ data: points, skipDuplicates: true })
          return true
        })) continue
        count.playerTouchMaps++
      }
    }
  } catch (error) {
    if (!(error instanceof AnalyticsBudgetReached)) throw error
    console.log(`Soccer Data import paused: ${error.reason}`)
  }
  console.log(JSON.stringify({ season, mode: write ? 'write' : 'dry-run', requests: requests.count, ...count }))
}

void run().catch((error: Error) => {
  console.error(error.message)
  process.exitCode = 1
}).finally(() => db.$disconnect())
