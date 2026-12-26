import { fixtureFingerprint, hasBookingRecipient, sameTeam, type CoverageEvent, type CoverageFixture, type CoveragePassingNetwork, type CoverageShot, type CoverageTacticalMetrics, type RecordedShots } from './match-coverage'
import type { PitchFixture, PitchTeam } from './pitch-api-match-details'

type PitchPlayer = { id: string; name: string; shirt_number?: number | null }
type PitchNetwork = {
  team: PitchTeam
  window: { kind: string; until_seconds: number }
  nodes: { player: PitchPlayer; avg_x: number | null; avg_y: number | null; passes: number; passes_received: number }[]
  edges: { from: PitchPlayer; to: PitchPlayer; passes: number }[]
}
export type PitchNetworks = { match_id: string; networks: PitchNetwork[] }
type PitchAdvancedTeam = {
  team: PitchTeam
  passing: { passes: number; pass_accuracy: number | null; progressive_passes: number | null }
  defending: { ppda: number | null; tackles: number | null; interceptions: number | null }
  territory: { field_tilt: number | null }
}
export type PitchAdvanced = { match_id: string; teams: PitchAdvancedTeam[] }
type PitchShot = {
  id: string; player: PitchPlayer; team_id: string; minute: number; minute_added?: number
  x: number; y: number; expected_goals?: number | null; event_type: string; is_own_goal?: boolean
}
export type PitchShots = { match_id: string; periods: { period: string; shots: PitchShot[] }[] }
export type PitchTeamStats = { match_id: string; home_team: PitchTeam; away_team: PitchTeam; periods: {
  period: string; groups: { items: { key: string; home: string; away: string }[] }[]
}[] }
type PlayerLookup = (player: PitchPlayer, teamId: number) => number | undefined

const int = (value: unknown, max = 10_000): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max
const scalar = (value: unknown, max = Infinity): number | null => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? value : null
const validPlayer = (player: PitchPlayer | undefined): player is PitchPlayer => !!player && /^p_[A-Za-z0-9]+$/.test(player.id) && typeof player.name === 'string' && !!player.name.trim()

function localTeam(fixture: CoverageFixture, provider: PitchFixture, team: PitchTeam) {
  if (team?.id === provider.home_team.id && sameTeam(team.name, fixture.homeTeam)) return fixture.homeTeam.id
  if (team?.id === provider.away_team.id && sameTeam(team.name, fixture.awayTeam)) return fixture.awayTeam.id
}

export function normalizePitchNetworks(fixture: CoverageFixture, provider: PitchFixture, payload: PitchNetworks | null) {
  const results = new Map<number, CoveragePassingNetwork>()
  if (payload?.match_id !== provider.id || !Array.isArray(payload.networks)) return results
  for (const network of payload.networks) {
    const teamId = localTeam(fixture, provider, network.team)
    const untilSeconds = network.window?.until_seconds
    if (!teamId || results.has(teamId) || !int(untilSeconds) || !untilSeconds || !Array.isArray(network.nodes) || !Array.isArray(network.edges)) continue
    const nodes = network.nodes.flatMap(node => {
      const x = scalar(node.avg_x, 105), y = scalar(node.avg_y, 68)
      const unlocated = node.avg_x === null && node.avg_y === null
      if (!validPlayer(node.player) || (!unlocated && (x === null || y === null)) || !int(node.passes) || !int(node.passes_received)) return []
      return [{ id: node.player.id, name: node.player.name.trim(), shirtNumber: int(node.player.shirt_number, 999) ? node.player.shirt_number : null,
        x: x === null ? null : x * 100 / 105, y: y === null ? null : y * 100 / 68, touches: node.passes + node.passes_received }]
    })
    const ids = new Set(nodes.map(node => node.id))
    if (ids.size !== nodes.length || nodes.length < 2) continue
    const links = network.edges.flatMap(edge => validPlayer(edge.from) && validPlayer(edge.to) &&
      ids.has(edge.from.id) && ids.has(edge.to.id) && edge.from.id !== edge.to.id && int(edge.passes) && edge.passes > 0
      ? [{ source: edge.from.id, target: edge.to.id, count: edge.passes }] : [])
    if (!links.length || new Set(links.map(link => `${link.source}:${link.target}`)).size !== links.length) continue
    results.set(teamId, { nodes, links, untilSeconds })
  }
  return results
}

export function normalizePitchMetrics(fixture: CoverageFixture, provider: PitchFixture, payload: PitchAdvanced | null) {
  const results = new Map<number, CoverageTacticalMetrics>()
  if (payload?.match_id !== provider.id || !Array.isArray(payload.teams)) return results
  for (const row of payload.teams) {
    const teamId = localTeam(fixture, provider, row.team)
    if (!teamId || results.has(teamId) || !int(row.passing?.passes)) continue
    results.set(teamId, {
      passes: row.passing.passes, passCompletion: scalar(row.passing.pass_accuracy, 100),
      ppda: scalar(row.defending?.ppda), progressivePasses: int(row.passing.progressive_passes) ? row.passing.progressive_passes : null,
      fieldTilt: scalar(row.territory?.field_tilt, 100), tackles: int(row.defending?.tackles) ? row.defending.tackles : null,
      interceptions: int(row.defending?.interceptions) ? row.defending.interceptions : null,
    })
  }
  return results
}

export function normalizePitchShots(fixture: CoverageFixture, provider: PitchFixture, payload: PitchShots | null, playerId: PlayerLookup,
  verifiedEvents: CoverageEvent[] = []): RecordedShots | undefined {
  if (!fixture.score || payload?.match_id !== provider.id || !Array.isArray(payload.periods)) return
  const teams = new Map([[provider.home_team.id, fixture.homeTeam.id], [provider.away_team.id, fixture.awayTeam.id]])
  const shots: CoverageShot[] = []
  const ids = new Set<string>()
  for (const period of payload.periods) {
    if (!['FirstHalf', 'SecondHalf', 'FirstHalfExtraTime', 'SecondHalfExtraTime'].includes(period.period)) continue
    if (!Array.isArray(period.shots)) return
    for (const row of period.shots) {
      const teamId = teams.get(row.team_id)
      const x = scalar(row.x, 105), y = scalar(row.y, 68)
      const added = row.minute_added ?? 0
      if (!teamId || !validPlayer(row.player) || !/^s_[A-Za-z0-9]+$/.test(row.id) || ids.has(row.id) ||
          !int(row.minute, 120) || !int(added, 60) || x === null || y === null || typeof row.event_type !== 'string' || !row.event_type) return
      ids.add(row.id)
      if (row.is_own_goal === true) continue
      shots.push({ id: `${provider.id}:${row.id}`, teamId, player: row.player.name.trim(), playerId: playerId(row.player, teamId) ?? null,
        minute: row.minute + added, x: x * 100 / 105, y: y * 100 / 68, xG: scalar(row.expected_goals, 1), outcome: row.event_type })
    }
  }
  const goals = (teamId: number) => shots.filter(shot => shot.teamId === teamId && shot.outcome === 'Goal').length
  const extra = { home: fixture.score.homeTeamGoals - goals(fixture.homeTeam.id), away: fixture.score.awayTeamGoals - goals(fixture.awayTeam.id) }
  // Own goals are verified in the timeline and excluded from attacking shots.
  const ownGoals = (teamId: number) => verifiedEvents.filter(event => event.eventType === 'goal' && event.team.id === teamId && ['OWN', 'OWN_GOAL'].includes(event.type ?? '')).length
  if (!shots.length || extra.home < 0 || extra.away < 0 ||
      (extra.home !== 0 && extra.home !== ownGoals(fixture.homeTeam.id)) ||
      (extra.away !== 0 && extra.away !== ownGoals(fixture.awayTeam.id))) return
  return { source: 'pitch-api-shots', fingerprint: fixtureFingerprint(fixture), values: shots,
    ...(extra.home || extra.away ? { ownGoalsExcluded: extra } : {}) }
}

export function normalizePitchShotTotals(fixture: CoverageFixture, provider: PitchFixture, payload: PitchTeamStats | null) {
  if (payload?.match_id !== provider.id || payload.home_team?.id !== provider.home_team.id || payload.away_team?.id !== provider.away_team.id ||
      !Array.isArray(payload.periods)) return
  const periods = payload.periods.filter(period => period.period === 'All')
  if (periods.length !== 1 || !Array.isArray(periods[0].groups)) return
  const totals = periods[0].groups.flatMap(group => Array.isArray(group.items) ? group.items : []).filter(item => item.key === 'total_shots')
  if (!totals.length || !totals.every(item => /^\d+$/.test(item.home) && /^\d+$/.test(item.away) && item.home === totals[0].home && item.away === totals[0].away)) return
  const home = Number(totals[0].home), away = Number(totals[0].away)
  if (!int(home) || !int(away)) return
  return { fingerprint: fixtureFingerprint(fixture), values: { home, away } }
}

function bookingKey(event: CoverageEvent) {
  const card = ['YELLOW', 'YELLOW_CARD'].includes(event.card ?? '') ? 'yellow'
    : ['RED', 'RED_CARD', 'SECOND_YELLOW'].includes(event.card ?? '') ? 'red' : undefined
  return event.eventType === 'booking' && card ? `${event.team.id}:${event.minute}:${event.injuryTime ?? 0}:${card}` : null
}

export function enrichBookingPlayers(events: CoverageEvent[], incoming: CoverageEvent[]) {
  return events.map(event => {
    const key = bookingKey(event)
    if (!key || hasBookingRecipient(event)) return event
    const matches = incoming.filter(row => bookingKey(row) === key)
    if (matches.length !== 1 || !matches[0].player?.name || events.filter(row => bookingKey(row) === key).length !== 1) return event
    return { ...event, player: matches[0].player, playerSource: 'pitch-api' as const }
  })
}
