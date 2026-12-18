import { isGoalkeeper } from './player-metrics'

export const playerPositionGroups = ['GOALKEEPER', 'DEFENDER', 'MIDFIELDER', 'FORWARD'] as const
export type PlayerPositionGroup = (typeof playerPositionGroups)[number]
export const playerPositionFilters = [...playerPositionGroups, 'OUTFIELD'] as const
export type PlayerPositionFilter = (typeof playerPositionFilters)[number]

export function matchesPlayerPosition(group: PlayerPositionGroup | null, filter?: PlayerPositionFilter) {
  if (!filter) return true
  return filter === 'OUTFIELD' ? group !== null && group !== 'GOALKEEPER' : group === filter
}

export function playerPositionGroup(position?: string | null, section?: string | null): PlayerPositionGroup | null {
  for (const label of [position, section]) {
    if (isGoalkeeper(label)) return 'GOALKEEPER'
    const name = label?.trim().toLowerCase().replace(/[_-]+/g, ' ') ?? ''
    if (/\bmidfield(er)?\b/.test(name)) return 'MIDFIELDER'
    if (/\b(defend(er)?|defen[cs]e|back|fullback|wingback|sweeper)\b/.test(name)) return 'DEFENDER'
    if (/\b(forward|striker|winger|attack(er)?|offen[cs]e)\b/.test(name)) return 'FORWARD'
  }
  return null
}
