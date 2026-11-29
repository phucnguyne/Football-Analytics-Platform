import type { Match } from '@/types/TypesBarrel'

function isUpcoming(match: Match, now: number) {
  return (match.status === 'SCHEDULED' || match.status === 'TIMED') && Date.parse(match.utcDate) >= now
}

export function getUpcomingFixtures(matches: readonly Match[], now: number) {
  return matches.filter((match) => isUpcoming(match, now))
    .sort((left, right) => Date.parse(left.utcDate) - Date.parse(right.utcDate))
}

export function getMatchdays(matches: readonly Match[], now: number) {
  const rounds = new Map<number, Match[]>()
  for (const match of matches) {
    if (isUpcoming(match, now) || !Number.isFinite(Date.parse(match.utcDate))) continue
    const day = match.matchday ?? 0
    const round = rounds.get(day)
    if (round) round.push(match)
    else rounds.set(day, [match])
  }

  return [...rounds].sort(([left], [right]) => right - left).map(([day, fixtures]) => ({
    day,
    matches: day === 0
      ? fixtures.sort((left, right) => Date.parse(right.utcDate) - Date.parse(left.utcDate))
      : fixtures,
  }))
}
