import { fixtureFingerprint, sameTeam, type CoverageEvent, type CoverageFixture, type MatchStatValues, type RecordedShots } from './match-coverage'
import { pitchApiEvents, type PitchEvents, type PitchFixture } from './pitch-api-match-details'

type LivePlayer = { player_id?: string; name?: string }
type LiveEvent = {
  type: string; minute: number; added: number; team_id: string
  player?: LivePlayer; assist?: LivePlayer; player_in?: LivePlayer; player_out?: LivePlayer
}
export type PitchLiveResponse = Pick<PitchFixture, 'home_team' | 'away_team' | 'score_home' | 'score_away'> & {
  match_id: string; live: boolean; status: string; fetched_at: string | null; stale: boolean
  events?: LiveEvent[]; stats?: { key: string; home: string; away: string }[]
}
export type PitchLiveSnapshot = {
  fetchedAt: string; score: NonNullable<CoverageFixture['score']>; events: CoverageEvent[]; statistics: MatchStatValues
}
export type PitchFinalCoverage = { fingerprint: string; events?: CoverageEvent[]; shots?: RecordedShots }
export type PitchRefresh = { fixtureKey: string; live: unknown; final: unknown }
const liveFreshnessMs = 3 * 60_000
export const pitchRefreshWindowMs = 6 * 60 * 60_000

export function pitchFixtureKey(fixture: CoverageFixture) {
  return fixtureFingerprint({ ...fixture, score: null })
}

export function matchesPitchKickoff(fixture: CoverageFixture, candidate: PitchFixture) {
  if (!/^m_[A-Za-z0-9]+$/.test(candidate.id) || !candidate.home_team?.name || !candidate.away_team?.name ||
      !sameTeam(candidate.home_team.name, fixture.homeTeam) || !sameTeam(candidate.away_team.name, fixture.awayTeam)) return false
  const kickoff = Date.parse(candidate.time_utc ?? '')
  return Number.isFinite(kickoff)
    ? Math.abs(kickoff - +fixture.utcDate) <= 15 * 60_000
    : candidate.date === fixture.utcDate.toISOString().slice(0, 10)
}

function count(value: unknown) {
  if (typeof value === 'string' && /^\d{1,3}$/.test(value)) value = Number(value)
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 150 ? value : null
}

const person = (player?: LivePlayer) => typeof player?.player_id === 'string' && typeof player.name === 'string'
  ? { id: player.player_id, name: player.name } : undefined

export function normalizePitchLive(fixture: CoverageFixture, provider: PitchFixture, payload: PitchLiveResponse | null, now = Date.now()): PitchLiveSnapshot | undefined {
  if (payload?.match_id !== provider.id || payload.live !== true || payload.status !== 'started' ||
      payload.home_team?.id !== provider.home_team.id || payload.away_team?.id !== provider.away_team.id || !payload.fetched_at) return
  const fetchedAt = Date.parse(payload.fetched_at)
  if (!Number.isFinite(fetchedAt) || fetchedAt > now + 30_000 || now - fetchedAt > liveFreshnessMs) return
  const home = count(payload.score_home)
  const away = count(payload.score_away)
  if (home === null || away === null) return
  const score = { homeTeamGoals: home, awayTeamGoals: away }
  const events: PitchEvents['events'] = Array.isArray(payload.events) ? payload.events.slice(0, 300).flatMap(event => {
    if (!event) return []
    const base = { minute: event.minute, minute_added: event.added, team_id: event.team_id }
    switch (event.type) {
      case 'goal': case 'own_goal': case 'penalty':
        return [{ ...base, event_type: 'goal', player: person(event.player), assist_player: person(event.assist),
          is_own_goal: event.type === 'own_goal', is_penalty: event.type === 'penalty' }]
      case 'yellow_card': case 'red_card': case 'second_yellow':
        return [{ ...base, event_type: event.type === 'yellow_card' ? 'yellowcard' : 'redcard', player: person(event.player) }]
      case 'substitution':
        return [{ ...base, event_type: 'substitution', player: person(event.player_out), sub_in_player: person(event.player_in) }]
      default: return []
    }
  }) : []
  const statistics: MatchStatValues = {}
  for (const [stat, keys] of [['shots', ['total_shots', 'shots']], ['shotsOnTarget', ['shots_on_target', 'on_target']]] as const) {
    const values = Array.isArray(payload.stats) ? payload.stats.filter(item => keys.some(key => item?.key === key)) : []
    const [item] = values
    if (!item || !values.every(value => value.home === item.home && value.away === item.away)) continue
    const pair = { home: count(item.home), away: count(item.away) }
    if (pair.home !== null && pair.away !== null) statistics[stat] = pair
  }
  const timeline = pitchApiEvents({ ...fixture, score }, provider, { match_id: provider.id, events }).events
  return { fetchedAt: new Date(fetchedAt).toISOString(), score, events: timeline?.values ?? [], statistics }
}

export function readPitchLive(fixture: CoverageFixture & { status: string }, refresh?: PitchRefresh | null, now = Date.now()) {
  if (!['IN_PLAY', 'PAUSED', 'FINISHED'].includes(fixture.status) || refresh?.fixtureKey !== pitchFixtureKey(fixture)) return
  const snapshot = refresh.live as PitchLiveSnapshot | null
  const age = now - Date.parse(snapshot?.fetchedAt ?? '')
  if (!snapshot || !Number.isFinite(age) || age < -30_000) return
  const scoreMatches = !fixture.score || (snapshot.score.homeTeamGoals === fixture.score.homeTeamGoals &&
    snapshot.score.awayTeamGoals === fixture.score.awayTeamGoals)
  if (fixture.status === 'FINISHED') {
    if (!fixture.score || !scoreMatches || now >= +fixture.utcDate + pitchRefreshWindowMs) return
  } else if (age > liveFreshnessMs) return
  return { ...snapshot, events: scoreMatches ? snapshot.events : [] }
}

export function readPitchFinal(fixture: CoverageFixture & { status: string }, refresh?: PitchRefresh | null) {
  if (fixture.status !== 'FINISHED' || refresh?.fixtureKey !== pitchFixtureKey(fixture)) return
  const final = refresh.final as PitchFinalCoverage | null
  return final?.fingerprint === fixtureFingerprint(fixture) ? final : undefined
}
