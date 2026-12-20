import { Prisma, type PrismaClient, type Position } from '@prisma/client'
import { nameKey, rosterNameMatches } from './player-import-identity'
import { resolveOfficialRosterIds } from '../src/player-identities'

interface ProviderPlayer {
  id: number
  name: string
  position?: string
  dateOfBirth?: string
  nationality?: string
  shirtNumber?: number
}

export interface ProviderTeam {
  id: number
  name: string
  shortName?: string | null
  tla?: string | null
  crest?: string | null
  founded?: number | null
  venue?: string | null
  address?: string | null
  website?: string | null
  clubColors?: string | null
  coach?: Prisma.InputJsonObject | null
  squad?: ProviderPlayer[]
}

function playerPosition(value: string | undefined): Position | undefined {
  const position = value?.toLowerCase()
  if (position?.includes('keeper')) return 'GOALKEEPER'
  if (position?.includes('midfield')) return 'MIDFIELDER'
  if (position && /defen[cd]|back/.test(position)) return 'DEFENDER'
  if (position && /forward|offen[cs]|winger|striker|attack/.test(position)) return 'FORWARD'
}

function profileData(team: ProviderTeam, previous: Prisma.JsonValue | null): Prisma.InputJsonObject {
  const stored = previous && typeof previous === 'object' && !Array.isArray(previous) ? previous : {}
  const date = (value: unknown) => {
    if (value && typeof value === 'object' && 'contract' in value) {
      const contract = value.contract
      if (contract && typeof contract === 'object' && 'start' in contract && typeof contract.start === 'string'
        && /^\d{4}-\d{2}(?:-\d{2})?$/.test(contract.start)) return contract.start
    }
  }
  const previousStart = date(stored.coach)
  const incomingStart = date(team.coach)
  const keepPreviousCoach = previousStart && (!incomingStart || incomingStart < previousStart)
  return {
    ...stored,
    ...(team.address ? { address: team.address } : {}),
    ...(team.website ? { website: team.website } : {}),
    ...(team.clubColors ? { clubColors: team.clubColors } : {}),
    ...(!keepPreviousCoach && team.coach?.name && team.coach?.id ? { coach: team.coach } : {}),
  }
}

/** Refresh the current roster without changing the historical dates of a player's club memberships. */
export async function refreshCurrentTeamProfiles(prisma: PrismaClient, teams: ProviderTeam[], fetchedAt: Date, reconcileRoster = true): Promise<number> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(1725304)`
    const savedTeams = await tx.team.findMany({
      where: { id: { in: teams.map(({ id }) => id) } },
      select: { id: true, profileSnapshot: true, profileFetchedAt: true },
    })
    const byTeam = new Map(savedTeams.map(team => [team.id, team]))
    const current = teams.filter(({ id }) => {
      const stored = byTeam.get(id)
      return stored && (!stored.profileFetchedAt || stored.profileFetchedAt <= fetchedAt)
    })

    for (const team of current) {
      await tx.team.update({ where: { id: team.id }, data: {
        name: team.name, shortName: team.shortName || team.tla || team.name,
        crest: team.crest ?? undefined, founded: team.founded ?? undefined, venue: team.venue ?? undefined,
        profileSnapshot: profileData(team, byTeam.get(team.id)?.profileSnapshot ?? null),
        profileFetchedAt: fetchedAt,
      } })
    }

    const officialRosters = current.flatMap(team => (team.squad ?? []).flatMap(member => {
      const position = playerPosition(member.position)
      if (!position || !Number.isSafeInteger(member.id) || member.id <= 0 || !member.name?.trim()) return []
      const date = member.dateOfBirth ? new Date(member.dateOfBirth) : null
      return [{ teamId: team.id, player: {
        id: member.id, name: member.name, position,
        shirtNumber: typeof member.shirtNumber === 'number' && Number.isInteger(member.shirtNumber) && member.shirtNumber >= 0 ? member.shirtNumber : undefined,
        nationality: member.nationality || undefined,
        dateOfBirth: date && Number.isFinite(date.getTime()) ? date : null,
      } }]
    }))
    if (!officialRosters.length) return 0
    const localIds = await resolveOfficialRosterIds(tx, officialRosters)
    const rosters = officialRosters.map(({ teamId, player }) => ({ teamId, player: { ...player, id: localIds.get(player.id) ?? player.id } }))

    const imported = [...new Map(rosters.map(({ player }) => [player.id, player])).values()]
    await tx.player.createMany({ data: imported, skipDuplicates: true })
    const persisted = await tx.player.findMany({
      where: { id: { in: imported.map(({ id }) => id) } },
      select: {
        id: true, name: true, dateOfBirth: true, pitchApiAliases: { select: { name: true } },
        teams: { where: { to: null }, select: { teamId: true } },
      },
    })
    const byId = new Map(persisted.map(player => [player.id, player]))
    const verified = rosters.filter(({ player }) => {
      const stored = byId.get(player.id)
      if (!stored) return false
      const sameBirthDate = !!stored.dateOfBirth && !!player.dateOfBirth &&
        stored.dateOfBirth.getTime() === player.dateOfBirth.getTime()
      if (stored.dateOfBirth && player.dateOfBirth && !sameBirthDate) return false
      return nameKey(stored.name) === nameKey(player.name) ||
        stored.pitchApiAliases.some(alias => nameKey(alias.name) === nameKey(player.name)) ||
        (sameBirthDate && rosterNameMatches(stored.name, player.name, player.name))
    })
    const metadata = [...new Map(verified.map(({ player }) => [player.id, player])).values()]
    if (metadata.length) {
      await tx.$executeRaw`
        UPDATE players p SET position = v.position::"Position",
          "shirtNumber" = COALESCE(v."shirtNumber", p."shirtNumber"),
          nationality = COALESCE(v.nationality, p.nationality),
          "dateOfBirth" = COALESCE(v."dateOfBirth", p."dateOfBirth"),
          "updatedAt" = CURRENT_TIMESTAMP
        FROM jsonb_to_recordset(${JSON.stringify(metadata)}::jsonb) AS v(
          id int, position text, "shirtNumber" int, nationality text, "dateOfBirth" timestamp(3))
        WHERE p.id = v.id AND (
          p.position IS DISTINCT FROM v.position::"Position" OR
          (v."shirtNumber" IS NOT NULL AND p."shirtNumber" IS DISTINCT FROM v."shirtNumber") OR
          (v.nationality IS NOT NULL AND p.nationality IS DISTINCT FROM v.nationality) OR
          (v."dateOfBirth" IS NOT NULL AND p."dateOfBirth" IS DISTINCT FROM v."dateOfBirth"))
      `
    }

    const members = new Set(persisted.flatMap(({ id, teams }) => teams.map(({ teamId }) => `${id}:${teamId}`)))
    const memberships = [...new Map(verified.map(({ teamId, player }) => [`${player.id}:${teamId}`, {
      playerId: player.id, teamId, shirtNumber: player.shirtNumber,
    }])).values()]
    const links = memberships.filter(({ playerId, teamId }) => !members.has(`${playerId}:${teamId}`))
    if (links.length) await tx.playerTeam.createMany({ data: links })
    if (memberships.length) {
      await tx.$executeRaw`
        UPDATE player_teams pt SET
          "rosterCurrent" = TRUE,
          "shirtNumber" = COALESCE(v."shirtNumber", pt."shirtNumber")
        FROM jsonb_to_recordset(${JSON.stringify(memberships)}::jsonb) AS v("playerId" int, "teamId" int, "shirtNumber" int)
        WHERE pt."playerId" = v."playerId" AND pt."teamId" = v."teamId" AND pt."to" IS NULL
          AND (NOT pt."rosterCurrent" OR (v."shirtNumber" IS NOT NULL AND pt."shirtNumber" IS DISTINCT FROM v."shirtNumber"))
      `
    }

    for (const team of reconcileRoster ? current : []) {
      const ids = memberships.filter(member => member.teamId === team.id).map(member => member.playerId)
      // The source must return at least a starting XI of distinct, verified players.
      // A partial, missing or ambiguous response must not remove existing members.
      if (ids.length < 11 || ids.length !== team.squad?.length) continue
      await tx.playerTeam.updateMany({
        where: { teamId: team.id, to: null, rosterCurrent: true, playerId: { notIn: ids },
          OR: [{ player: { pitchApiId: null } }, { player: { footballDataId: { not: null } } }] },
        data: { rosterCurrent: false },
      })
    }
    return links.length
  }, { timeout: 30000 })
}
