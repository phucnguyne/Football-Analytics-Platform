export const MIN_SEARCH_LENGTH = 2
export const MAX_SEARCH_LENGTH = 80

export type SearchResults = {
  players: { id: number; name: string; team: { name: string } | null }[]
  teams: { id: number; name: string }[]
  matches: { id: number; home: string; away: string; utcDate: string; league: string }[]
}

export function escapeSearchTerm(query: string) {
  return query.replace(/[\\%_]/g, '\\$&')
}

export const playerNameCharacters = 'øłđðı'
export const playerNameReplacements = 'olddi'
export const playerNameMarks = '[\u0300-\u036f]'
export const playerNameApostrophes = "['’‘ʼ]"
const nameMarks = new RegExp(playerNameMarks, 'g')
const nameCharacters = new RegExp(`[${playerNameCharacters}]`, 'g')
const nameApostrophes = new RegExp(playerNameApostrophes, 'g')

export function normalizePlayerSearchName(value: string) {
  return value.toLowerCase().normalize('NFKD')
    .replace(nameMarks, '')
    .replace(nameCharacters, (character) => playerNameReplacements[playerNameCharacters.indexOf(character)])
    .replace(nameApostrophes, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

export function searchPlayerNames<T extends { name: string }>(players: readonly T[], query: string) {
  const normalized = normalizePlayerSearchName(query)
  if (!normalized && query.trim()) return []
  const tokens = normalized ? normalized.split(' ') : []
  return players.flatMap((player) => {
    const name = normalizePlayerSearchName(player.name)
    if (!tokens.every((token) => name.includes(token))) return []
    const words = name.split(' ')
    const rank = name === normalized ? 0 : name.startsWith(normalized) ? 1
      : tokens.every((token) => words.some((word) => word.startsWith(token))) ? 2 : 3
    return [{ player, rank }]
  }).sort((a, b) => a.rank - b.rank || a.player.name.localeCompare(b.player.name)).map(({ player }) => player)
}

export function splitFixtureQuery(query: string) {
  const [home, away, extra] = query.split(/\s+(?:vs?\.?|versus|[-–—])\s+/i)
  return home && away && !extra ? [home, away] as const : null
}
