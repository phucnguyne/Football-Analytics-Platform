import {
  hasMatchStats, matchFixture, matchStatKeys, type CoverageEvent, type CoverageFixture,
  type CoverageLineup, type CoveragePlayer, type MatchCoverage, type MatchSide, type MatchStatValues,
} from './match-coverage'

type Team = { id: number; name: string }
type ProviderEvent = {
  team?: Team; time?: string; type?: string; player?: string; playerId?: number
  assist?: string; substituted?: string; assistingPlayerId?: number
}
type LineupPlayer = { id?: number; name: string; number?: number; position?: string }
type ProviderLineup = Team & {
  formation?: string
  initialLineup?: LineupPlayer[][]
  substitutes?: LineupPlayer[]
}
type ProviderStatistic = { team?: Team; statistics?: { displayName: string; value: unknown }[] }
export type HighlightlyMatch = {
  id: number
  date: string
  homeTeam: Team
  awayTeam: Team
  league?: { id: number; name: string; season: number }
  country?: { name: string }
  state?: { description?: string; score?: { current?: string } }
  statistics?: ProviderStatistic[]
  events?: ProviderEvent[]
}

const leagueAliases: Record<string, string[]> = {
  'premier league': ['premier league'],
  'la liga': ['la liga', 'laliga', 'primera division'],
  'primera division': ['la liga', 'laliga', 'primera division'],
  '1. bundesliga': ['bundesliga', '1. bundesliga'],
  'champions league': ['uefa champions league', 'champions league'],
  'fifa world cup': ['world cup', 'fifa world cup'],
}

export function highlightlyLeagueName(localName: string) {
  return leagueAliases[localName.toLowerCase()]?.[0] ?? localName
}

export function matchesHighlightlyFixture(local: CoverageFixture, candidate: HighlightlyMatch, leagueName: string) {
  const name = candidate.league?.name.toLowerCase()
  const expected = leagueAliases[leagueName.toLowerCase()] ?? [leagueName.toLowerCase()]
  const scoreMatch = candidate.state?.score?.current?.match(/^\s*(\d+)\s*[-–:]\s*(\d+)\s*$/)
  if (!name || !expected.includes(name) || !candidate.homeTeam || !candidate.awayTeam) return false
  if (local.score && !candidate.state?.description?.startsWith('Finished')) return false
  return matchFixture(local, {
    date: candidate.date, home: candidate.homeTeam.name, away: candidate.awayTeam.name,
    score: scoreMatch ? { home: Number(scoreMatch[1]), away: Number(scoreMatch[2]) } : undefined,
  })
}

const statNames = {
  possession: ['ball possession', 'possession'],
  shots: ['total shots', 'shots total', 'shots'],
  shotsOnTarget: ['shots on target', 'shots on goal'],
  corners: ['corners', 'corner kicks'],
  fouls: ['fouls', 'fouls committed'],
  yellowCards: ['yellow cards'],
  redCards: ['red cards'],
}

function parseNumber(raw: unknown, possession: boolean) {
  const number = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim()
    ? Number(raw.trim().replace(/%$/, '')) : NaN
  if (!Number.isFinite(number) || number < 0) return null
  if (possession && number <= 1 && (typeof raw !== 'string' || !raw.includes('%'))) return Math.round(number * 100)
  return number
}

function player(id?: number, name?: string): CoveragePlayer | null {
  return Number.isSafeInteger(id) && id! > 0 && name?.trim() ? { id: id!, name: name.trim() } : null
}

export function highlightlyCoverage(local: CoverageFixture, match: HighlightlyMatch,
  lineups?: Partial<Record<'homeTeam' | 'awayTeam', ProviderLineup>>,
): MatchCoverage {
  const coverage: MatchCoverage = {}
  const stats: MatchStatValues = {}
  const sides: MatchSide[] = ['home', 'away']
  const records = sides.map((side) => {
    const provider = match[`${side}Team`]
    return new Map(match.statistics?.find(({ team }) => team?.id === provider.id)
      ?.statistics?.map(({ displayName, value }) => [displayName.toLowerCase(), value]))
  })
  for (const key of matchStatKeys) {
    const [home, away] = records.map((record) => parseNumber(
      statNames[key].map((name) => record.get(name)).find((value) => value != null), key === 'possession',
    ))
    if (home != null || away != null) stats[key] = { home, away }
  }
  const totalShots = (record: Map<string, unknown>) => {
    const parts = ['shots on target', 'shots off target', 'blocked shots'].map((name) => parseNumber(record.get(name), false))
    return parts.every((part) => part !== null) ? parts.reduce<number>((sum, part) => sum + (part ?? 0), 0) : null
  }
  const homeShots = stats.shots?.home ?? totalShots(records[0])
  const awayShots = stats.shots?.away ?? totalShots(records[1])
  if (homeShots != null || awayShots != null) stats.shots = { home: homeShots, away: awayShots }
  if (hasMatchStats(stats)) coverage.statistics = { source: 'highlightly', values: stats }

  const teams = new Map([[match.homeTeam.id, local.homeTeam], [match.awayTeam.id, local.awayTeam]])
  const events = (match.events ?? []).flatMap((event): CoverageEvent[] => {
    const team = teams.get(event.team?.id ?? -1)
    const time = event.time?.match(/^(\d{1,3})(?:\+(\d{1,2}))?$/)
    if (!team || !time) return []
    const base = { team, minute: Number(time[1]), injuryTime: time[2] ? Number(time[2]) : null }
    const primary = player(event.playerId, event.player)
    switch (event.type) {
      case 'Goal': case 'Own Goal': case 'Penalty':
        return [{ ...base, eventType: 'goal', scorer: primary,
          assist: player(event.assistingPlayerId, event.assist),
          type: event.type === 'Own Goal' ? 'OWN' : event.type === 'Penalty' ? 'PENALTY' : 'REGULAR' }]
      case 'Yellow Card': case 'Red Card':
        return [{ ...base, eventType: 'booking', player: primary,
          card: event.type === 'Yellow Card' ? 'YELLOW_CARD' : 'RED_CARD' }]
      case 'Substitution':
        return [{ ...base, eventType: 'sub', playerIn: primary, playerOut: player(event.assistingPlayerId, event.substituted) }]
      default:
        return []
    }
  })
  if (events.length) coverage.events = { source: 'highlightly', values: events }

  const confirmed = sides.flatMap((side): CoverageLineup[] => {
    const property = `${side}Team` as const
    const team = lineups?.[property]
    if (!team || team.id !== match[property].id) return []
    const players = (team.initialLineup ?? []).flat().flatMap((entry) => {
      const person = player(entry.id, entry.name)
      return person ? [{ ...person, position: entry.position, shirtNumber: entry.number }] : []
    })
    if (!players.length) return []
    const bench = team.substitutes?.flatMap((entry) => {
      const name = entry.name?.trim()
      if (!name) return []
      const identified = player(entry.id, name)
      return [{ ...identified, name, position: entry.position, shirtNumber: entry.number }]
    })
    return [{ teamId: local[property].id, formation: team.formation, players, ...(bench?.length && { bench }) }]
  })
  if (confirmed.length) coverage.lineups = { source: 'highlightly', values: confirmed }
  return coverage
}

export function highlightlyClient(key: string, request: (url: URL, init: RequestInit) => Promise<Response> = fetch) {
  async function get<T>(path: string, parameters: Record<string, string> = {}): Promise<T | null> {
    const url = new URL(path, 'https://soccer.highlightly.net')
    url.search = new URLSearchParams(parameters).toString()
    const response = await request(url, { headers: { 'x-rapidapi-key': key }, redirect: 'error', signal: AbortSignal.timeout(9000) })
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`Highlightly HTTP ${response.status}`)
    return response.json() as Promise<T>
  }
  return {
    async list(params: Record<string, string>) {
      const result = await get<{ data?: HighlightlyMatch[]; pagination?: { totalCount?: number } }>('/matches', params)
      return { matches: result?.data ?? [], total: result?.pagination?.totalCount ?? 0 }
    },
    async details(id: number) {
      const result = await get<HighlightlyMatch | HighlightlyMatch[]>(`/matches/${id}`)
      return Array.isArray(result) ? result[0] : result
    },
    lineups: (id: number) => get<Partial<Record<'homeTeam' | 'awayTeam', ProviderLineup>>>(`/lineups/${id}`),
  }
}
