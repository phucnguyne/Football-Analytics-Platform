import type { Match } from '@/types/TypesBarrel'

export function isUpcoming(match: Match, now: number) {
  return (match.status === 'SCHEDULED' || match.status === 'TIMED') && Date.parse(match.utcDate) >= now
}

export function getUpcomingFixtures(matches: readonly Match[], now: number) {
  return matches.filter((match) => isUpcoming(match, now))
    .sort((left, right) => Date.parse(left.utcDate) - Date.parse(right.utcDate))
}

export function getMatchdays(matches: readonly Match[], now: number) {
  const rounds = new Map<number, Match[]>()
  for (const match of matches) {
    if (!Number.isFinite(Date.parse(match.utcDate))) continue
    const day = match.matchday ?? 0
    const round = rounds.get(day)
    if (round) round.push(match)
    else rounds.set(day, [match])
  }

  const priority = (match: Match) => match.status === 'IN_PLAY' || match.status === 'PAUSED' ? 0
    : match.status === 'FINISHED' ? 1 : isUpcoming(match, now) ? 3 : 2
  return [...rounds].flatMap(([day, fixtures]) => {
    const started = fixtures.filter((match) => !isUpcoming(match, now))
    if (!started.length) return []
    const latest = Math.max(...started.map((match) => Date.parse(match.utcDate)))
    return [{ day, latest, matches: (day ? fixtures : started).sort((left, right) => {
      const leftPriority = priority(left)
      const rightPriority = priority(right)
      const dateOrder = Date.parse(left.utcDate) - Date.parse(right.utcDate)
      return leftPriority - rightPriority || (leftPriority === 3 ? dateOrder : -dateOrder) || left.id.localeCompare(right.id)
    }) }]
  }).sort((left, right) => Number(!left.day) - Number(!right.day) || right.latest - left.latest || right.day - left.day)
}
