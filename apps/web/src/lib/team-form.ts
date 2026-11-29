import type { Match } from '@/types/TypesBarrel'

export function recentTeamForm(fixtures: readonly Match[]) {
  const form = new Map<string, ('W' | 'D' | 'L')[]>()
  for (const fixture of fixtures.slice().sort((left, right) => Date.parse(right.utcDate) - Date.parse(left.utcDate))) {
    const home = fixture.score?.homeTeamGoals
    const away = fixture.score?.awayTeamGoals
    if (fixture.status !== 'FINISHED' || home == null || away == null) continue
    const outcomes = [
      [fixture.homeTeam.id, home === away ? 'D' : home > away ? 'W' : 'L'],
      [fixture.awayTeam.id, home === away ? 'D' : away > home ? 'W' : 'L'],
    ] as const
    for (const [id, outcome] of outcomes) {
      const items = form.get(id) ?? []
      if (items.length < 5) items.push(outcome)
      form.set(id, items)
    }
  }
  return form
}
