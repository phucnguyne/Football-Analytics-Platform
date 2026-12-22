import type { PrismaClient } from '@prisma/client'
import { nameKey } from '../src/player-identities'
export { nameKey } from '../src/player-identities'

export async function resolvePremierLeagueSeason(db: Pick<PrismaClient, 'season'>, year?: string, current = false) {
  if (current) {
    if (year !== undefined) throw new Error('Choose --season or --current-season')
    const seasons = await db.season.findMany({
      where: { league: { name: 'Premier League' }, isCurrent: true }, select: { year: true },
    })
    if (seasons.length !== 1) throw new Error('Expected exactly one current Premier League season')
    return seasons[0].year
  }
  const season = Number(year)
  if (!Number.isSafeInteger(season) || season < 1992) throw new Error('Specify --season=YYYY or --current-season')
  return season
}

const teamAliases: Record<string, string> = {
  brighton: 'brightonhovealbion', newcastle: 'newcastleunited', manchesterutd: 'manchesterunited',
  manutd: 'manchesterunited', mancity: 'manchestercity', spurs: 'tottenhamhotspur',
  tottenham: 'tottenhamhotspur', wolves: 'wolverhamptonwanderers', wolverhampton: 'wolverhamptonwanderers',
  nottmforest: 'nottinghamforest', westham: 'westhamunited', bournemouthafc: 'bournemouth',
  leeds: 'leedsunited', ipswich: 'ipswichtown', coventry: 'coventrycity',
}

export function teamKey(value: string) {
  const key = nameKey(value.replace(/\b(football club|fc|afc|and)\b/gi, ''))
  return teamAliases[key] ?? key
}

export function uniqueMatch<T>(rows: readonly T[], condition: (row: T) => boolean): T | undefined {
  const matches = rows.filter(condition)
  return matches.length === 1 ? matches[0] : undefined
}

export function playerByNameAndBirthDate<T extends { name: string; dateOfBirth: Date | null }>(
  players: readonly T[], birthDate: string, names: (string | undefined)[],
) {
  if (!/^\d{4}-\d\d-\d\d$/.test(birthDate)) return undefined
  const keys = new Set(names.map(nameKey).filter(Boolean))
  return uniqueMatch(players, (player) => player.dateOfBirth?.toISOString().slice(0, 10) === birthDate && keys.has(nameKey(player.name)))
}

export function rosterNameMatches(local: string, shortName?: string, fullName?: string) {
  const tokens = (name: string | undefined) => (name ?? '').trim().split(/\s+/).map(nameKey).filter(Boolean)
  const localWords = tokens(local)
  const fullWords = tokens(fullName)
  if (localWords.length < 2) return false

  // Middle names can differ between the league roster and the provider's registered name.
  if (fullWords.length > 2 && localWords[0] === fullWords[0] && localWords.at(-1) === fullWords.at(-1)) return true

  const shortWords = tokens(shortName)
  return shortWords.length >= 2 && shortWords[0].length === 1 &&
    shortWords[0] === localWords[0][0] && shortWords.slice(1).join('') === localWords.slice(1).join('')
}

type RosterMember = { id: number; name: string; pitchApiAliases?: { sourceId: string; name: string }[];
  teams: { teamId: number; from: Date | null; to: Date | null }[] }

// Verified provider profiles and appearances in the corresponding club fixtures.
// Single-name aliases are accepted only for their verified provider ID.
const verifiedAliases = [
  ['player_ust10bewjj7d', 'Emmanuel Emegha', 150599, 'Emanuel Emegha'],
  ['player_fqperw6uj0j0', 'Jair', 179782, 'Jair Paula'],
  ['player_15jeidr0uq2k', 'Reinildo Mandava', 37094, 'Reinildo'],
  ['player_hhwyqq78tl1m', 'Alisson', 1795, 'Alisson Becker'],
  ['player_ye8229r1nrgo', 'Manuel Ángel Morán', 291727, 'Manuel Angel'],
  ['player_gxffmhcs3gxh', 'Kevin', 179122, 'Kevin Santos'],
  ['player_ihfaztoqsehy', 'Victor Lindelöf', 3492, 'Victor Nilsson-Lindelöf'],
  ['player_6uue27wuxv50', 'Josh King', 246418, 'Joshua King'],
  ['player_ew96guax0nj9', 'Andy Robertson', 7868, 'Andrew Robertson'],
  ['player_zhuzhukbs0l3', 'Florentino Luís', 37560, 'Florentino'],
  ['player_m1vf73anff12', 'Yéremy Pino', 152505, 'Yeremi Pino'],
  ['player_0wusdtnkqfb6', 'Tino Livramento', 168712, 'Valentino Livramento'],
  ['p_1LnhdW', 'Djordje Petrović', 121765, 'Đorđe Petrović'],
  ['p_2siSV9', 'Gabriel', 23128, 'Gabriel Magalhães'],
  ['p_1soZQ8', 'Vitaliy Mykolenko', 16165, 'Vitalii Mykolenko'],
  ['p_12ZKIz', 'Joseph Willock', 7798, 'Joe Willock'],
  ['p_3FRiNW', 'Alysson Edward', 260718, 'Alysson'],
  ['p_1xlH9a', 'Abdul Fatawu', 187162, 'Abdul Issahaku'],
  ['p_0uzlv6', 'Jair Cunha', 179782, 'Jair Paula'],
  ['p_4dgH0u', 'Yehor Yarmoliuk', 204421, 'Yegor Yarmolyuk'],
  ['p_45Flbu', 'Igor Thiago', 138230, 'Thiago'],
  ['p_1E46UG', 'Malick Diouf', 193633, 'El Hadji Malick Diouf'],
  ['p_3ubYGy', 'Edward Nketiah', 7800, 'Eddie Nketiah'],
  ['p_0i4lOF', 'Daniel Burn', 4870, 'Dan Burn'],
  ['p_3x8RjE', 'Ben Gannon-Doak', 176789, 'Ben Doak'],
  ['p_36IsBr', 'Charly Alcaraz', 140269, 'Carlos Alcaraz'],
  ['p_3tgbqD', 'Junior Kroupi', 204241, 'Eli Kroupi'],
  ['p_3ohYYb', 'Kevin', 179122, 'Kevin Santos'],
  ['p_207PS8', 'Joseph Gomez', 7862, 'Joe Gomez'],
  ['p_3GDs05', 'Konstantinos Tsimikas', 7383, 'Kostas Tsimikas'],
  ['p_0DiQ2L', 'Yankuba Minteh', 187482, 'Yankubah Minteh'],
  ['p_0pVLLS', 'Arnaud Kalimuendo-Muinga', 130668, 'Arnaud Kalimuendo'],
  ['p_3Xi7Nz', 'Jean-Mattéo Bahoya', 185882, 'Jean Bahoya'],
  ['p_38JpnL', "Matthew O'Riley", 3974, "Matt O'Riley"],
  ['p_0YWEnz', 'Promise David', 260992, 'Promise Akinpelu'],
  ['p_12aGDa', 'Mykhaylo Mudryk', 98978, 'Mykhailo Mudryk'],
  ['p_2pBrSb', 'Juanlu Sánchez', 180038, 'Juanlu'],
  ['p_1x8bXy', 'Kaine Kesler-Hayden', 171509, 'Kaine Kesler'],
] as const

const rosterAliases = new Map([
  ['olimcburnie', 'olivermcburnie'],
  ['mickeyvandeven', 'mickyvandeven'],
])

function rosterKey(name: string) {
  const key = nameKey(name)
  return rosterAliases.get(key) ?? key
}

export function verifiedProviderLinks(entries: readonly { sourceId: string; playerId: number }[]) {
  const candidates = new Map<string, Set<number>>()
  for (const { sourceId, playerId } of entries) {
    const ids = candidates.get(sourceId) ?? new Set<number>()
    ids.add(playerId)
    candidates.set(sourceId, ids)
  }
  return new Map([...candidates].map(([sourceId, ids]) => [sourceId, ids.size === 1 ? [...ids][0] : null] as const))
}

export function resolveRosterPlayer<T extends RosterMember>(roster: readonly T[], sourceId: string, name: string,
  teamId: number, date: Date, links: ReadonlyMap<string, number | null>) {
  const dated = roster.filter(player => player.teams.some(team => team.teamId === teamId &&
    (!team.from || team.from <= date) && (!team.to || team.to >= date)))
  const linkedId = links.get(sourceId)
  if (linkedId === null) return undefined
  if (linkedId !== undefined) {
    // The caller has verified the provider fixture and the player's team in it.
    // A stable ID plus a matching name also covers transfers where the local
    // roster contains only the player's new club.
    return roster.find(player => player.id === linkedId && (player.teams.some(team => team.teamId === teamId) ||
      rosterKey(player.name) === rosterKey(name) || player.pitchApiAliases?.some(alias => alias.sourceId === sourceId && nameKey(alias.name) === nameKey(name)) ||
      verifiedAliases.some(([id, remote, localId, local]) =>
        id === sourceId && localId === linkedId && nameKey(remote) === nameKey(name) && nameKey(local) === nameKey(player.name))))
  }
  const alias = verifiedAliases.find(([id, remote]) => id === sourceId && nameKey(remote) === nameKey(name))
  if (alias) return dated.find(player => player.id === alias[2] && nameKey(player.name) === nameKey(alias[3]))

  const exact = dated.filter(player => rosterKey(player.name) === rosterKey(name) ||
    player.pitchApiAliases?.some(alias => rosterKey(alias.name) === rosterKey(name)))
  if (exact.length) return exact.length === 1 ? exact[0] : undefined
  // A full-name variant verified for one provider can also resolve the same
  // unique dated club identity when another provider reports that name.
  return uniqueMatch(dated, player => verifiedAliases.some(([, remote, id, local]) =>
    remote.includes(' ') && nameKey(remote) === nameKey(name) && id === player.id && nameKey(local) === nameKey(player.name)) ||
    rosterNameMatches(player.name, name, name) || rosterNameMatches(name, undefined, player.name))
}

export function providerNumber(value: unknown, { integer = false, max = Infinity } = {}) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 && number <= max && (!integer || Number.isInteger(number)) ? number : null
}

export function splitCsvRow(line: string) {
  const parts: string[] = []
  let quoted = false
  let field = ''
  for (let index = 0; index < line.length; index++) {
    const character = line[index]
    if (character === '"') {
      if (quoted && line[index + 1] === '"') {
        index++
        field += '"'
      } else quoted = !quoted
    } else if (character === ',' && !quoted) {
      parts.push(field)
      field = ''
    } else field += character
  }
  if (quoted) throw new Error('Unclosed quoted CSV field')
  return [...parts, field]
}

export function parsePlayerCsv(contents: string, label: string, required: string[]) {
  const [header, ...rows] = contents.replace(/^\uFEFF/, '').trimEnd().split(/\r?\n/)
  const fields = splitCsvRow(header)
  if (!required.every((column) => fields.includes(column))) throw new Error(`Missing required columns in ${label}`)
  return rows.map((row) => {
    const values = splitCsvRow(row)
    if (values.length !== fields.length) throw new Error(`Invalid CSV row in ${label}`)
    return Object.fromEntries(fields.map((field, index) => [field, values[index]]))
  })
}
