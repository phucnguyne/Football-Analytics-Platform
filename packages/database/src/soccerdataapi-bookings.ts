import { fixtureFingerprint, matchFixture, hasBookingRecipient, type CoverageEvent, type CoverageFixture } from './match-coverage'
import { nameKey } from './player-identities'

type SoccerdataCard = {
  event_type: string
  event_minute: string
  team: 'home' | 'away'
  player?: { id: number; name: string } | null
}

type SoccerdataFixture = {
  id: number
  date: string
  time: string
  status: string
  teams: { home: { name: string }; away: { name: string } }
  goals?: { home_ft_goals: number; away_ft_goals: number }
  events?: SoccerdataCard[]
}

// Individually verified discrepancies in the provider's recipient or minute data.
// The fixture fingerprint and source identity must still match the live catalogue.
const verifiedRecipients = [
  {
    matchId: 560659, fingerprint: '2026-11-29T14:05:00.000Z:397:67:0:1', teamId: 397,
    minute: 61, sourceMinute: 58, sourceId: 203564, name: 'Fabian Hürzeler',
    evidenceUrl: 'https://www.fotmob.com/matches/brighton-hove-albion-vs-newcastle-united/3gos5a?player=1131987',
  },
  {
    matchId: 560673, fingerprint: '2026-12-05T16:35:00.000Z:66:1076:3:1', teamId: 66,
    minute: 78, sourceMinute: 78, sourceId: 200384, name: 'Mauricio Pochettino',
    evidenceUrl: 'https://www.eurolivescores.com/match/index/date/2026-12-05/id/537302',
  },
]

/** SoccerDataAPI.com exposes events in its bulk Premier League season response. */
export async function soccerdataApiFixtures(
  key: string, year: number, request: (url: URL, init: RequestInit) => Promise<Response>,
) {
  const url = new URL('https://api.soccerdataapi.com/matches/')
  url.searchParams.set('league_id', '228')
  url.searchParams.set('season', `${year}-${year + 1}`)
  url.searchParams.set('auth_token', key)
  const response = await request(url, { headers: { 'Accept-Encoding': 'gzip', Accept: 'application/json' }, redirect: 'error' })
  if (!response.ok) throw new Error(`SoccerDataAPI season request failed (${response.status})`)
  const data: unknown = await response.json()
  if (!Array.isArray(data)) throw new Error('SoccerDataAPI did not return a season catalogue')
  const league = data.find(row => row?.league_id === 228 && row.season?.year === `${year}-${year + 1}`)
  if (!league || !Array.isArray(league.stage)) throw new Error('SoccerDataAPI Premier League season not available')
  return league.stage.flatMap((stage: { matches?: SoccerdataFixture[] } | null) => Array.isArray(stage?.matches) ? stage.matches : []) as SoccerdataFixture[]
}

export function matchesSoccerdataApiFixture(local: CoverageFixture, provider: SoccerdataFixture) {
  if (!provider) return false
  const date = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(provider.date ?? '')
  if (!date || !/^\d{2}:\d{2}$/.test(provider.time ?? '') || provider.status !== 'finished' || !local.score ||
      !Number.isSafeInteger(provider.id) || provider.id < 1 || !provider.goals ||
      typeof provider.teams?.home?.name !== 'string' || typeof provider.teams?.away?.name !== 'string') return false
  return matchFixture(local, {
    date: `${date[3]}-${date[2]}-${date[1]}T${provider.time}:00Z`,
    home: provider.teams.home.name,
    away: provider.teams.away.name,
    score: { home: provider.goals.home_ft_goals, away: provider.goals.away_ft_goals },
  })
}

function matchesName(known: string, reported: string) {
  if (nameKey(known) === nameKey(reported)) return true
  const abbreviated = /^([\p{L}])\.\s+(.+)$/u.exec(reported.trim())
  const parts = known.trim().split(/\s+/)
  return !!abbreviated && parts.length > 1 && nameKey(parts[0]).startsWith(nameKey(abbreviated[1])) &&
    nameKey(parts.slice(1).join(' ')) === nameKey(abbreviated[2])
}

export function enrichSoccerdataApiBookings(fixture: CoverageFixture, provider: SoccerdataFixture, events: CoverageEvent[]) {
  if (!matchesSoccerdataApiFixture(fixture, provider) || !Array.isArray(provider.events)) return events
  const cards = provider.events.flatMap(row => {
    if (!row || typeof row.player?.name !== 'string') return []
    const clock = /^(\d{1,3})(?:\+(\d{1,2}))?$/.exec(row.event_minute ?? '')
    const card = row.event_type === 'yellow_card' ? 'YELLOW_CARD' : row.event_type === 'red_card' ? 'RED_CARD' : null
    const name = row.player.name.trim()
    const playerId = row.player?.id
    if (!clock || !card || !name || typeof playerId !== 'number' || !Number.isSafeInteger(playerId) || playerId < 1 ||
        !['home', 'away'].includes(row.team) || Number(clock[1]) > 120) return []
    return [{ card, teamId: row.team === 'home' ? fixture.homeTeam.id : fixture.awayTeam.id,
      name, sourceId: playerId, minute: Number(clock[1]), injuryTime: clock[2] ? Number(clock[2]) : null }]
  })
  const sameIncident = (event: CoverageEvent, card: typeof cards[number]) => event.eventType === 'booking' &&
    event.team.id === card.teamId && event.card === card.card && Math.abs(event.minute - card.minute) <= 1 &&
    (card.injuryTime === null || (event.injuryTime ?? 0) === card.injuryTime)

  // First exclude recipients already named in the existing timeline, including abbreviated provider names.
  const remaining = cards.filter(card => !events.some(event => {
    const name = event.player?.name ?? event.bookingRecipient?.name
    return name && sameIncident(event, card) && matchesName(name, card.name)
  }))
  const unnamed = events.filter(event => event.eventType === 'booking' && !hasBookingRecipient(event))
  return events.map(event => {
    if (!unnamed.includes(event)) return event
    const verified = verifiedRecipients.find(row => row.matchId === fixture.id && row.fingerprint === fixtureFingerprint(fixture) &&
      row.teamId === event.team.id && row.minute === event.minute && event.card === 'YELLOW_CARD' && event.injuryTime === null)
    if (verified && unnamed.filter(row => row.team.id === event.team.id && row.minute === event.minute && row.card === event.card && row.injuryTime === event.injuryTime).length === 1) {
      const reported = remaining.filter(card => card.teamId === event.team.id && card.card === event.card && card.sourceId === verified.sourceId &&
        card.minute === verified.sourceMinute && matchesName(verified.name, card.name))
      if (reported.length === 1) {
        const { sourceId, minute, injuryTime } = reported[0]
        return { ...event, bookingRecipient: { source: 'soccerdataapi' as const, name: verified.name, sourceId, minute, injuryTime, evidenceUrl: verified.evidenceUrl } }
      }
    }
    const candidates = remaining.filter(card => sameIncident(event, card))
    if (candidates.length !== 1 || unnamed.filter(row => sameIncident(row, candidates[0])).length !== 1) return event
    const { name, sourceId, minute, injuryTime } = candidates[0]
    // This feed includes coaching staff as well as players. Keep the reported recipient independent of player identity.
    return { ...event, bookingRecipient: { source: 'soccerdataapi' as const, name, sourceId, minute, injuryTime } }
  })
}
