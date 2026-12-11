import { hasMatchStats, matchFixture, matchStatKeys, type CoverageEvent, type CoverageFixture, type CoverageLineup, type CoveragePlayer, type MatchCoverage, type MatchStatValues } from './match-coverage'

type Team = { id: number; name: string }
type Player = { id?: number; name?: string; number?: number | null; pos?: string }
export type ApiFootballMatch = {
  fixture: { id: number; date: string; status?: { short?: string } }
  teams: { home: Team; away: Team }
  goals?: { home: number | null; away: number | null }
  league?: { name?: string }
  statistics?: { team: Team; statistics: { type: string; value: string | number | null }[] }[]
  events?: {
    team?: Team; time?: { elapsed?: number; extra?: number | null }; type?: string; detail?: string
    player?: Player; assist?: Player
  }[]
  lineups?: { team: Team; formation?: string; startXI?: { player: Player }[]; substitutes?: { player: Player }[] }[]
}

export function matchesApiFootballFixture(local: CoverageFixture, match: ApiFootballMatch) {
  if (!match.fixture || !match.teams?.home || !match.teams?.away) return false
  if (local.score && !['FT', 'AET', 'PEN'].includes(match.fixture.status?.short ?? '')) return false
  return matchFixture(local, {
    date: match.fixture.date, home: match.teams.home.name, away: match.teams.away.name, score: match.goals,
  })
}

const statNames = {
  possession: 'Ball Possession', shots: 'Total Shots', shotsOnTarget: 'Shots on Goal', corners: 'Corner Kicks', fouls: 'Fouls',
  yellowCards: 'Yellow Cards', redCards: 'Red Cards',
}

function person(player?: Player): CoveragePlayer | null {
  return player?.id && Number.isSafeInteger(player.id) && player.id > 0 && player.name?.trim()
    ? { id: player.id, name: player.name.trim() } : null
}

export function apiFootballCoverage(local: CoverageFixture, match: ApiFootballMatch): MatchCoverage {
  const coverage: MatchCoverage = {}
  const teams = new Map([[match.teams.home.id, local.homeTeam], [match.teams.away.id, local.awayTeam]])
  const matches = [match.teams.home.id, match.teams.away.id]
  const stats: MatchStatValues = {}
  const rows = matches.map((id) => new Map(match.statistics?.find((row) => row.team.id === id)
    ?.statistics.map(({ type, value }) => [type, value])))
  for (const key of matchStatKeys) {
    const [home, away] = rows.map((row) => {
      const value = row.get(statNames[key])
      const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value.replace(/%$/, '')) : NaN
      return Number.isFinite(n) && n >= 0 ? n : null
    })
    if (home != null || away != null) stats[key] = { home, away }
  }
  if (hasMatchStats(stats)) coverage.statistics = { source: 'api-football', values: stats }

  const events = (match.events ?? []).flatMap((event): CoverageEvent[] => {
    const team = teams.get(event.team?.id ?? -1)
    if (!team || event.time?.elapsed == null) return []
    const detail = event.detail?.toLowerCase() ?? ''
    const base = { team, minute: event.time.elapsed, injuryTime: event.time.extra ?? null }
    switch (event.type?.toLowerCase()) {
      case 'goal':
        return detail.includes('missed') ? [] : [{ ...base, eventType: 'goal', scorer: person(event.player),
          assist: person(event.assist), type: detail.includes('own') ? 'OWN' : detail.includes('penalty') ? 'PENALTY' : 'REGULAR' }]
      case 'card': {
        const card = detail.includes('red') ? 'RED_CARD' : detail.includes('yellow') ? 'YELLOW_CARD' : null
        return card ? [{ ...base, eventType: 'booking', player: person(event.player), card }] : []
      }
      case 'subst':
        return [{ ...base, eventType: 'sub', playerOut: person(event.player), playerIn: person(event.assist) }]
      default:
        return []
    }
  })
  if (events.length) coverage.events = { source: 'api-football', values: events }
  const lineups = (match.lineups ?? []).flatMap(({ team, formation, startXI, substitutes }): CoverageLineup[] => {
    const localTeam = teams.get(team.id)
    if (!localTeam) return []
    const readPlayers = (entries: { player: Player }[] = []) => entries.flatMap(({ player }) => {
      const identified = person(player)
      return identified ? [{ ...identified, shirtNumber: player.number, position: player.pos }] : []
    })
    const players = readPlayers(startXI)
    const bench = readPlayers(substitutes)
    return players.length ? [{ teamId: localTeam.id, formation, players, ...(bench.length && { bench }) }] : []
  })
  if (lineups.length) coverage.lineups = { source: 'api-football', values: lineups }
  return coverage
}

export class ApiFootballPlanError extends Error {}

export function apiFootballMatchClient(key: string, request: (url: URL, init: RequestInit) => Promise<Response> = fetch) {
  async function get(parameters: Record<string, string>): Promise<ApiFootballMatch[]> {
    const url = new URL('https://v3.football.api-sports.io/fixtures')
    url.search = new URLSearchParams(parameters).toString()
    const response = await request(url, { headers: { 'x-apisports-key': key }, redirect: 'error', signal: AbortSignal.timeout(10000) })
    if (!response.ok) throw new Error(`API-Football HTTP ${response.status}`)
    const result: { response?: ApiFootballMatch[]; errors?: Record<string, unknown> } = await response.json()
    const errors = Object.keys(result.errors ?? {})
    if (errors.includes('plan')) throw new ApiFootballPlanError('API-Football plan does not include this request')
    if (errors.length) throw new Error(`API-Football: ${errors.join(', ')}`)
    return result.response ?? []
  }
  return {
    list: (date: string) => get({ date }),
    season: (league: number, season: number) => get({ league: String(league), season: String(season), status: 'FT-AET-PEN' }),
    detailsBatch: (ids: number[]) => get({ ids: ids.join('-') }),
    async details(id: number) { return (await get({ id: String(id) }))[0] },
  }
}
