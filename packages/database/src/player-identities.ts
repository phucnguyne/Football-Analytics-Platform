import type { Prisma, Position } from '@prisma/client'

export const LOCAL_PLAYER_ID_START = 1_500_000_000

export function nameKey(value: string | null | undefined) {
  return (value ?? '').replace(/\\u([0-9a-f]{4})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/đ/g, 'd').replace(/[^a-z0-9]/g, '')
}

export type OfficialRosterIdentity = {
  teamId: number
  player: { id: number; name: string; position: Position; dateOfBirth?: Date | null }
}

type StoredIdentity = {
  id: number; name: string; position: Position; dateOfBirth: Date | null
  footballDataId: number | null; pitchApiId: string | null; teams: { teamId: number }[]
  pitchApiAliases?: { name: string }[]
}

export function matchingPitchIdentity(rows: readonly StoredIdentity[], entry: OfficialRosterIdentity) {
  const { player, teamId } = entry
  const normalized = nameKey(player.name)
  if (!normalized || player.name.trim().split(/\s+/).length < 2) return undefined
  const matches = rows.filter(row => row.pitchApiId && row.footballDataId === null && row.id >= LOCAL_PLAYER_ID_START &&
    (nameKey(row.name) === normalized || row.pitchApiAliases?.some(alias => nameKey(alias.name) === normalized)) &&
    row.position === player.position && row.teams.some(team => team.teamId === teamId) &&
    (!row.dateOfBirth || !player.dateOfBirth || +row.dateOfBirth === +player.dateOfBirth))
  return matches.length === 1 ? matches[0] : undefined
}

/** Resolve official roster IDs while keeping the local ID of a previously imported PitchAPI player. */
export async function resolveOfficialRosterIds(tx: Prisma.TransactionClient, entries: readonly OfficialRosterIdentity[]) {
  const ids = [...new Set(entries.map(({ player }) => player.id))]
  const teams = [...new Set(entries.map(({ teamId }) => teamId))]
  const stored = await tx.player.findMany({
    where: { OR: [{ id: { in: ids } }, { footballDataId: { in: ids } },
      { pitchApiId: { not: null }, footballDataId: null, teams: { some: { teamId: { in: teams } } } }] },
    select: { id: true, name: true, position: true, dateOfBirth: true, footballDataId: true, pitchApiId: true,
      pitchApiAliases: { select: { name: true } }, teams: { select: { teamId: true } } },
  })
  const resolved = new Map<number, number>()
  for (const entry of entries) {
    const official = entry.player.id
    if (resolved.has(official)) continue
    const existing = stored.find(row => row.id === official || row.footballDataId === official)
    if (existing) {
      resolved.set(official, existing.id)
      continue
    }
    const candidate = matchingPitchIdentity(stored, entry)
    if (candidate) {
      await tx.player.update({ where: { id: candidate.id }, data: { footballDataId: official } })
      candidate.footballDataId = official
    }
    resolved.set(official, candidate?.id ?? official)
  }
  return resolved
}
