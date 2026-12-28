import { sameTeam, type CoverageEvent, type CoverageFixture, type CoverageLineup, type CoveragePlayer, type MatchCoverage } from './match-coverage'

export type PitchTeam = { id: string; name: string }
type PitchLeague = { id: string; name: string; country_code: string; seasons: string[] }
export type PitchFixture = {
  id: string; date?: string | null; time_utc?: string | null; home_team: PitchTeam; away_team: PitchTeam
  score_home?: number | null; score_away?: number | null
}
type PitchPerson = { id: string; name: string }
type PitchEvent = {
  event_type: string; minute: number; minute_added?: number | null; team_id: string; player?: PitchPerson
  sub_in_player?: PitchPerson; assist_player?: PitchPerson; is_own_goal?: boolean; is_penalty?: boolean
}
export type PitchEvents = { match_id: string; events: PitchEvent[] }
type PitchLineupPlayer = { player_id: string; name: string; shirt_number?: string | number; position_id?: number }
type PitchLineup = { confirmed: boolean; formation?: string; starters: PitchLineupPlayer[]; subs?: PitchLineupPlayer[] }
export type PitchLineups = { match_id: string; home_team: PitchTeam; away_team: PitchTeam; home: PitchLineup; away: PitchLineup }

export function matchesPitchFixture(local: CoverageFixture, provider: PitchFixture) {
  if (typeof provider.id !== 'string' || !provider.id || !provider.home_team?.name || !provider.away_team?.name ||
      provider.score_home !== local.score?.homeTeamGoals || provider.score_away !== local.score?.awayTeamGoals ||
      !sameTeam(provider.home_team.name, local.homeTeam) || !sameTeam(provider.away_team.name, local.awayTeam)) return false
  const time = Date.parse(provider.time_utc ?? '')
  return Number.isFinite(time)
    ? Math.abs(time - +local.utcDate) <= 15 * 60_000
    : provider.date === local.utcDate.toISOString().slice(0, 10)
}

export function pitchApiClient(key: string, request: (url: URL, init: RequestInit) => Promise<Response>) {
  async function get<T>(path: string, params: Record<string, string> = {}) {
    const url = new URL(`/v1${path}`, 'https://api.pitchapi.dev')
    url.search = new URLSearchParams(params).toString()
    const response = await request(url, { headers: { 'X-API-KEY': key }, redirect: 'error' })
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`PitchAPI ${path} returned HTTP ${response.status}`)
    const body = await response.json() as { data?: T }
    if (!body?.data) throw new Error(`PitchAPI ${path} returned no data`)
    return body.data
  }
  return {
    get,
    async premierLeagueFixtures(year: number, status: 'played' | 'all' = 'played') {
      const season = `${year}/${year + 1}`
      const catalog = await get<{ leagues: PitchLeague[] }>('/leagues')
      if (!Array.isArray(catalog?.leagues)) throw new Error('PitchAPI returned an invalid league catalogue')
      const leagues = catalog.leagues.filter(row => row.name === 'Premier League' &&
        ['eng', 'gb', 'gb-eng', 'gbr'].includes(row.country_code?.toLowerCase()) && row.seasons?.includes(season))
      if (leagues.length !== 1 || !leagues[0].id) throw new Error(`PitchAPI has no unique English Premier League for ${season}`)
      const league = leagues[0]
      const list = await get<{ league?: { id: string; season: string }; matches: PitchFixture[] }>(
        `/leagues/${encodeURIComponent(league.id)}/matches`, { season, status })
      if (list?.league?.id !== league.id || list.league.season !== season || !Array.isArray(list.matches)) {
        throw new Error('PitchAPI returned a different competition or season')
      }
      return list.matches
    },
  }
}

function person(value?: PitchPerson): CoveragePlayer | null {
  if (typeof value?.id !== 'string' || !/^p_[A-Za-z0-9]+$/.test(value.id) || typeof value.name !== 'string' || !value.name.trim()) return null
  return { id: value.id, name: value.name.trim() }
}

export function pitchApiEvents(local: CoverageFixture, match: PitchFixture, payload: PitchEvents | null): MatchCoverage {
  if (!local.score || payload?.match_id !== match.id || !Array.isArray(payload.events) || !payload.events.length) return {}
  const teams = new Map([[match.home_team.id, local.homeTeam], [match.away_team.id, local.awayTeam]])
  const events: CoverageEvent[] = []
  for (const entry of payload.events) {
    if (!['goal', 'yellowcard', 'redcard', 'substitution'].includes(entry.event_type)) continue
    const team = teams.get(entry.team_id)
    const minute = entry.minute
    const added = entry.minute_added ?? 0
    const player = person(entry.player)
    if (!team || !Number.isInteger(minute) || minute < 0 || minute > 120 || !Number.isInteger(added) || added < 0 || added > 60) return {}
    const base = { team, minute, injuryTime: added || null }
    if (entry.event_type === 'goal') {
      if (!player) return {}
      events.push({ ...base, eventType: 'goal', scorer: player, assist: person(entry.assist_player),
        type: entry.is_own_goal ? 'OWN' : entry.is_penalty ? 'PENALTY' : 'REGULAR' })
    } else if (entry.event_type === 'substitution') {
      const incoming = person(entry.sub_in_player)
      if (!player || !incoming) return {}
      events.push({ ...base, eventType: 'sub', playerOut: player, playerIn: incoming })
    } else {
      // Some official team bookings identify the club and minute but omit the recipient.
      events.push({ ...base, eventType: 'booking', player, card: entry.event_type === 'yellowcard' ? 'YELLOW_CARD' : 'RED_CARD' })
    }
  }
  const goals = (teamId: number) => events.filter(event => event.eventType === 'goal' && event.team.id === teamId).length
  // The provider's team ID credits the scoring side even for own goals.
  if (!events.length || goals(local.homeTeam.id) !== local.score.homeTeamGoals || goals(local.awayTeam.id) !== local.score.awayTeamGoals) return {}
  return { events: { source: 'pitch-api', values: events } }
}

export function pitchApiLineups(local: CoverageFixture, match: PitchFixture, payload: PitchLineups | null): MatchCoverage {
  if (payload?.match_id !== match.id || payload.home_team?.id !== match.home_team.id || payload.away_team?.id !== match.away_team.id) return {}
  const lineupPlayer = (entry: PitchLineupPlayer): CoveragePlayer | null => {
    const player = person({ id: entry.player_id, name: entry.name })
    if (!player) return null
    const shirt = /^\d{1,3}$/.test(String(entry.shirt_number ?? '')) ? Number(entry.shirt_number) : null
    return { ...player, shirtNumber: shirt }
  }
  const values: CoverageLineup[] = []
  for (const [side, teamId] of [['home', local.homeTeam.id], ['away', local.awayTeam.id]] as const) {
    const lineup = payload[side]
    if (lineup?.confirmed !== true || !Array.isArray(lineup.starters) || lineup.starters.length !== 11) return {}
    const players = lineup.starters.map(lineupPlayer).filter((p): p is CoveragePlayer => p !== null)
    if (players.length !== 11 || new Set(players.map(p => p.id)).size !== 11) return {}
    const bench = Array.isArray(lineup.subs) ? lineup.subs.map(lineupPlayer).filter((p): p is CoveragePlayer => p !== null) : []
    const seen = new Set(players.map(p => p.id))
    const uniqueBench = bench.filter(p => {
      if (seen.has(p.id)) return false
      seen.add(p.id)
      return true
    })
    const formation = typeof lineup.formation === 'string' && /^[1-9](?:-[1-9]){2,4}$/.test(lineup.formation) &&
      lineup.formation.split('-').reduce((sum, n) => sum + Number(n), 0) === 10 ? lineup.formation : undefined
    values.push({ teamId, players, formation, ...(uniqueBench.length && { bench: uniqueBench }) })
  }
  return { lineups: { source: 'pitch-api', values } }
}
