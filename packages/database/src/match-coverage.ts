export const MATCH_COVERAGE_KEY = '__verifiedMatchCoverage'

export type MatchDetailSource = 'api-football' | 'highlightly' | 'football-data.co.uk' | 'statsbomb-open-data' | 'pitch-api'
export type MatchSide = 'home' | 'away'
export type StatPair = Record<MatchSide, number | null>
export const matchStatKeys = ['possession', 'shots', 'shotsOnTarget', 'corners', 'fouls', 'yellowCards', 'redCards'] as const
export type MatchStatValues = Partial<Record<(typeof matchStatKeys)[number], StatPair>>
export type MatchCards = Pick<MatchStatValues, 'yellowCards' | 'redCards'>

export type CoverageTeam = { id: number; name: string; shortName?: string }
export type CoveragePlayerId = number | string
export type CoveragePlayer = { id: CoveragePlayerId; name: string; shirtNumber?: number | null; position?: string | null }
export type CoverageBookingRecipient = {
  source: 'soccerdataapi'
  sourceId: number
  name: string
  minute: number
  injuryTime: number | null
  evidenceUrl?: string
}
export type CoverageEvent = {
  eventType: 'goal' | 'booking' | 'sub'
  minute: number
  injuryTime: number | null
  team: CoverageTeam
  type?: string
  card?: string
  scorer?: CoveragePlayer | null
  assist?: CoveragePlayer | null
  player?: CoveragePlayer | null
  playerIn?: CoveragePlayer | null
  playerOut?: CoveragePlayer | null
  playerSource?: 'pitch-api'
  bookingRecipient?: CoverageBookingRecipient
}

export function hasBookingRecipient(event: CoverageEvent) {
  return !!(event.player?.name || event.bookingRecipient?.name)
}
export type CoverageBenchPlayer = Omit<CoveragePlayer, 'id'> & { id?: CoveragePlayerId }
export type CoverageLineup = { teamId: number; formation?: string; players: CoveragePlayer[]; bench?: CoverageBenchPlayer[] }
export type CoverageShot = {
  id: string
  teamId: number
  player: string
  playerId: number | null
  minute: number
  x: number
  y: number
  xG: number | null
  outcome: string
}
export type RecordedShots = {
  source: 'understat-shots' | 'soccer-data-shots' | 'pitch-api-shots'
  fingerprint: string
  values: CoverageShot[]
  unlinkedPlayerIds?: Record<string, string>
  ownGoalsExcluded?: { home: number; away: number }
}
export type CoveragePassingNetwork = {
  nodes: { id: CoveragePlayerId; name: string; shirtNumber: number | null; x: number | null; y: number | null; touches: number }[]
  links: { source: CoveragePlayerId; target: CoveragePlayerId; count: number }[]
  untilSeconds: number
}
export type CoverageTacticalMetrics = {
  passes: number
  passCompletion: number | null
  ppda: number | null
  progressivePasses: number | null
  fieldTilt: number | null
  tackles: number | null
  interceptions: number | null
}
export type CoverageTactics = {
  fingerprint: string
  matchId: string
  teams: { teamId: number; passingNetwork: CoveragePassingNetwork | null; metrics: CoverageTacticalMetrics | null }[]
}
export type HighlightlyFixtureLink = {
  id: number
  homeId: number
  awayId: number
  fingerprint: string
}
type Recorded<T> = { source: MatchDetailSource; values: T }
export type MatchCoverage = {
  scheduledHighlightlyImport?: { fingerprint: string; runId: string }
  statistics?: Recorded<MatchStatValues>
  discipline?: Recorded<MatchCards>
  events?: Recorded<CoverageEvent[]>
  lineups?: Recorded<CoverageLineup[]>
  highlightlyFixture?: HighlightlyFixtureLink
  apiFootballFixture?: { id: number; fingerprint: string }
  highlightlyCheckedAt?: string
  apiFootballCheckedAt?: string
  pitchApiCheckedAt?: string
  highlightlyBoxScore?: { fingerprint: string; checkedAt: string; expected: number; matched: number; complete: boolean }
  shots?: RecordedShots
  pitchApiShots?: RecordedShots
  pitchApiShotTotals?: { fingerprint: string; values: StatPair }
  pitchApiTactics?: CoverageTactics
  pitchApiAnalyticsCheck?: { fingerprint: string; checkedAt: string }
  soccerDataBoxScore?: {
    fingerprint: string
    expected: number
    checkedAt: string
    complete: boolean
    players: { sourceId: string; playerId: number; teamId: number }[]
  }
  soccerDataTouchChecks?: { fingerprint: string; unavailable: Record<string, string> }
  soccerDataShotMapCheck?: { fingerprint: string; checkedAt: string }
  pitchApiHeatmap?: { fingerprint: string; matchId: string; expectedPlayers: number; matchedPlayers: number; checkedAt?: string }
}

const clubAliases: Record<string, string> = {
  manunited: 'manchesterunited', manutd: 'manchesterunited', manchesterutd: 'manchesterunited',
  mancity: 'manchestercity', spurs: 'tottenhamhotspur', tottenham: 'tottenhamhotspur',
  brighton: 'brightonhovealbion', newcastle: 'newcastleunited', nottmforest: 'nottinghamforest',
  nottingham: 'nottinghamforest', wolves: 'wolverhamptonwanderers', wolverhampton: 'wolverhamptonwanderers',
  westham: 'westhamunited', leeds: 'leedsunited', ipswich: 'ipswichtown', hull: 'hullcity',
  coventry: 'coventrycity', leicester: 'leicestercity', stoke: 'stokecity', swansea: 'swanseacity',
  norwich: 'norwichcity', qpr: 'queensparkrangers', westbrom: 'westbromwichalbion',
  westbromwich: 'westbromwichalbion',
  inter: 'internazionale', intermilan: 'internazionale', milan: 'acmilan',
  verona: 'hellasverona', roma: 'asroma',
  atletico: 'atleticomadrid', athmadrid: 'atleticomadrid', athbilbao: 'athleticbilbao', athleticclub: 'athleticbilbao',
  celta: 'celtavigo', espanol: 'rcdespanyol', espanyol: 'rcdespanyol', betis: 'realbetis', sociedad: 'realsociedad',
  vallecano: 'rayovallecano', spgijon: 'sportinggijon', lacoruna: 'rcdeportivolacoruna', levante: 'levanteud',
  parissg: 'parissaintgermain', psg: 'parissaintgermain', stetienne: 'saintetienne',
  marseille: 'olympiquedemarseille', nice: 'ogcnice', reims: 'stadedereims', monaco: 'asmonaco',
  caen: 'stademalherbecaen', ajacciogfco: 'gazelecajaccio', ajaccio: 'acajaccio',
  clermont: 'clermontfoot', brest: 'stadebrestois',
  bayern: 'bayernmunchen', bayernmunich: 'bayernmunchen', dortmund: 'borussiadortmund',
  leverkusen: 'bayerleverkusen', gladbach: 'borussiamonchengladbach',
  monchengladbach: 'borussiamonchengladbach',
}

export function teamKey(value: string): string {
  const key = value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .replace(/\b(football club|afc|fc|cf|and)\b/g, '').replace(/[^a-z0-9]/g, '')
  return clubAliases[key] ?? key
}

export function sameTeam(provider: string, team: CoverageTeam): boolean {
  const key = teamKey(provider)
  return !!key && [team.name, team.shortName].some((name) => name && teamKey(name) === key)
}

export type CoverageFixture = {
  id: number
  utcDate: Date
  homeTeam: CoverageTeam
  awayTeam: CoverageTeam
  score: { homeTeamGoals: number; awayTeamGoals: number } | null
}

export function fixtureFingerprint(match: CoverageFixture): string {
  return [
    match.utcDate.toISOString(), match.homeTeam.id, match.awayTeam.id,
    match.score?.homeTeamGoals, match.score?.awayTeamGoals,
  ].join(':')
}

export function matchFixture(local: CoverageFixture, candidate: {
  date: string; home: string; away: string; score?: StatPair
}, checkTime = true): boolean {
  const localTime = local.utcDate.getTime()
  const providerTime = Date.parse(candidate.date)
  if (!Number.isFinite(providerTime) || (checkTime
    ? Math.abs(localTime - providerTime) > 3 * 60 * 60_000
    : local.utcDate.toISOString().slice(0, 10) !== candidate.date.slice(0, 10))) return false
  if (!sameTeam(candidate.home, local.homeTeam) || !sameTeam(candidate.away, local.awayTeam)) return false
  const score = local.score
  return !score || (candidate.score?.home === score.homeTeamGoals && candidate.score.away === score.awayTeamGoals)
}

export function hasMatchStats(values: MatchStatValues | undefined): boolean {
  return !!values && matchStatKeys.some((key) => values[key]?.home != null || values[key]?.away != null)
}

export function readMatchCoverage(raw: unknown): MatchCoverage {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const coverage = (raw as Record<string, unknown>)[MATCH_COVERAGE_KEY]
  return coverage && typeof coverage === 'object' && !Array.isArray(coverage) ? coverage as MatchCoverage : {}
}

export function readVerifiedMatchStatistics(raw: unknown) {
  const statistics = readMatchCoverage(raw).statistics
  return statistics && hasMatchStats(statistics.values) ? statistics : undefined
}

export function readVerifiedMatchCards(raw: unknown) {
  const coverage = readMatchCoverage(raw)
  if (coverage.discipline) return coverage.discipline
  const stats = coverage.statistics
  if (!stats) return undefined
  const { yellowCards, redCards } = stats.values
  return yellowCards || redCards ? { source: stats.source, values: { yellowCards, redCards } } : undefined
}

/** Prefer a complete, internally coherent shot map and preserve the original source. */
export function selectVerifiedShots(fixture: CoverageFixture & { rawData: unknown }): RecordedShots | undefined {
  const coverage = readMatchCoverage(fixture.rawData)
  const fingerprint = fixtureFingerprint(fixture)
  const valid = (shots?: RecordedShots) => shots?.fingerprint === fingerprint && shots.values.length ? shots : undefined
  const original = valid(coverage.shots)
  const pitch = valid(coverage.pitchApiShots)
  if (!original || !pitch) return pitch ?? original
  const totals = coverage.statistics?.values.shots
  if (totals?.home != null && totals.away != null) {
    const deviation = (shots: RecordedShots) =>
      Math.abs(shots.values.filter(shot => shot.teamId === fixture.homeTeam.id).length - totals.home!) +
      Math.abs(shots.values.filter(shot => shot.teamId === fixture.awayTeam.id).length - totals.away!)
    const difference = deviation(pitch) - deviation(original)
    if (difference !== 0) return difference < 0 ? pitch : original
  } else if (pitch.values.length + (pitch.ownGoalsExcluded?.home ?? 0) + (pitch.ownGoalsExcluded?.away ?? 0) < original.values.length) return original
  const missing = (shots: RecordedShots) => shots.values.filter(shot => shot.playerId === null || shot.xG === null).length
  return missing(pitch) < missing(original) ? pitch : original
}

// Published match reports corroborate the recorded shot maps for these two
// fixtures. The provider aggregate totals stay available as alternative data.
const reportedShotTotals = [
  { matchId: 560562, fingerprint: '2026-09-05T14:00:00.000Z:351:73:0:0', values: { home: 12, away: 12 },
    source: 'stats-perform-report', url: 'https://www.soccernews.com/de-zerbi-confident-goals-will-come-at-spurs-despite-city-ground-blank/404398/' },
  { matchId: 560686, fingerprint: '2026-12-12T15:00:00.000Z:349:67:0:3', values: { home: 14, away: 12 },
    source: 'statsbench', url: 'https://blog.statsbench.com/ipswich-town-vs-newcastle-united-prediction-props-2026-12-12/' },
]

export function readCorroboratedShotTotals(fixture: CoverageFixture & { rawData: unknown }) {
  const report = reportedShotTotals.find(row => row.matchId === fixture.id && row.fingerprint === fixtureFingerprint(fixture))
  if (!report) return undefined
  const shots = selectVerifiedShots(fixture)?.values
  if (!shots || shots.filter(shot => shot.teamId === fixture.homeTeam.id).length !== report.values.home ||
      shots.filter(shot => shot.teamId === fixture.awayTeam.id).length !== report.values.away) return undefined
  return report
}

export function isHistoricalEventMatch(raw: unknown): boolean {
  if (raw == null) return true
  return typeof raw === 'object' && !Array.isArray(raw) && !('id' in raw)
}

export function matchCoverageCounts(coverage: MatchCoverage) {
  const confirmedTeams = new Set(coverage.lineups?.values
    .filter(({ players }) => players.length === 11 && new Set(players.map((player) => player.id)).size === 11)
    .map(({ teamId }) => teamId))
  return {
    statistics: hasMatchStats(coverage.statistics?.values),
    events: !!coverage.events?.values.length,
    lineups: confirmedTeams.size === 2,
  }
}
