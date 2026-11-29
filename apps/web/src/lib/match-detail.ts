import type { FootballDataMatchDetail, FootballDataMatchEvent, FootballDataTeam } from '@/types/football-data'

export function matchEvents(match: FootballDataMatchDetail, supplements: FootballDataMatchEvent[]) {
  const ofType = (events: FootballDataMatchEvent[] | undefined, eventType: string) =>
    (events ?? []).map((event) => ({ ...event, eventType }))
  const events = [
    ...ofType(match.goals, 'goal'),
    ...ofType(match.bookings, 'booking'),
    ...ofType(match.substitutions, 'sub'),
    ...ofType(match.shots, 'shot'),
    ...supplements,
  ]
  const seen = new Set<string>()
  return events.filter((event) => {
    if (event.analyticsSource === 'GENERATED') return false
    const actor = event.player ?? event.scorer ?? event.playerOut
    const key = JSON.stringify([
      event.eventType, event.team?.id, event.minute, event.injuryTime ?? 0,
      actor?.name?.trim().toLowerCase(), event.playerIn?.name?.trim().toLowerCase(),
      event.eventType === 'shot' ? [event.x, event.y] : null,
    ])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }).sort((a, b) => (a.minute ?? 0) - (b.minute ?? 0) || (a.injuryTime ?? 0) - (b.injuryTime ?? 0))
}

export function applyLiveSubstitutions(team: FootballDataTeam, events: FootballDataMatchEvent[]) {
  if (!team.lineup?.length) return team
  const lineup = [...team.lineup]
  for (const event of events) {
    if (event.eventType !== 'sub' || event.team?.id !== team.id || !event.playerIn || !event.playerOut) continue
    const outgoing = lineup.findIndex((player) => player.id === event.playerOut?.id && player.name === event.playerOut.name)
    if (outgoing < 0 || lineup.some((player) => player.id === event.playerIn?.id)) continue
    lineup.splice(outgoing, 1, { ...event.playerIn, position: 'SUB_IN' })
  }
  return { ...team, lineup }
}
