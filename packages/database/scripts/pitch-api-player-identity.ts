import type { Position, Prisma, PrismaClient } from '@prisma/client'
import { fixtureFingerprint, type CoverageFixture, type CoveragePlayer } from '../src/match-coverage'
import { nameKey, rosterNameMatches } from './player-import-identity'

export type PitchPlayerProfile = {
  id: string; name: string; position_id?: number; shirt_number?: string; country_code?: string; image_url?: string
}

const positions: Record<number, Position> = { 0: 'GOALKEEPER', 1: 'DEFENDER', 2: 'MIDFIELDER', 3: 'FORWARD' }
export const pitchRosterSelect = { id: true, name: true, pitchApiId: true, footballDataId: true, pitchApiLastSeenAt: true,
  pitchApiAliases: { select: { sourceId: true, name: true } },
  teams: { select: { id: true, teamId: true, from: true, to: true, rosterCurrent: true } } } as const
export type PitchRosterPlayer = Prisma.PlayerGetPayload<{ select: typeof pitchRosterSelect }>

export function pitchLineupNameMatches(full: string, short: string) {
  const words = short.trim().split(/\s+/).map(nameKey).filter(Boolean)
  const fullWords = full.trim().split(/\s+/).map(nameKey).filter(Boolean)
  return words.length >= 3 && fullWords.length > words.length && words.every((word, i) => word === fullWords[i])
}

export function verifiedPitchProfile(sourceId: string, name: string, profile: PitchPlayerProfile | null,
  lineup: CoveragePlayer | undefined, alternative?: PitchPlayerProfile | null) {
  if (!/^p_[A-Za-z0-9]+$/.test(sourceId) || profile?.id !== sourceId || !lineup ||
    !nameKey(name) || nameKey(profile.name) !== nameKey(name)) return undefined
  const position = profile.position_id === undefined ? undefined : positions[profile.position_id]
  if (!position) return undefined
  const number = /^\d{1,3}$/.test(profile.shirt_number ?? '') ? Number(profile.shirt_number) : null
  let alias: { sourceId: string; name: string } | undefined
  if (lineup.id !== sourceId) {
    // The provider may emit a shortened duplicate profile for the lineup. Verify both
    // reference records and the confirmed shirt number before joining their IDs.
    if (typeof lineup.id !== 'string' || alternative?.id !== lineup.id ||
      !pitchLineupNameMatches(profile.name, lineup.name) || nameKey(alternative.name) !== nameKey(lineup.name) ||
      !profile.country_code || alternative.country_code !== profile.country_code || alternative.position_id !== profile.position_id ||
      number === null || Number(alternative.shirt_number) !== number || lineup.shirtNumber !== number) return undefined
    alias = { sourceId: alternative.id, name: alternative.name }
  } else if (nameKey(lineup.name) !== nameKey(name)) return undefined
  const photo = /^https:\/\/cdn\.pitchapi\.dev\/images\/players\/[a-f0-9]+\.webp$/.test(profile.image_url ?? '') ? profile.image_url : null
  const nationality = /^[A-Z]{2,3}$/.test(profile.country_code ?? '') ? profile.country_code : null
  return { player: { name: profile.name.trim(), position, shirtNumber: lineup.shirtNumber ?? number, photo, nationality, pitchApiId: sourceId }, alias }
}

// Only create a source identity when the existing roster has no plausible matching player.
export function possibleExistingPlayer(roster: readonly { name: string; teams: { teamId: number }[] }[], name: string, teamId: number) {
  return roster.some(player => nameKey(player.name) === nameKey(name) ||
    (player.teams.some(team => team.teamId === teamId) &&
      (rosterNameMatches(player.name, name, name) || rosterNameMatches(name, undefined, player.name))))
}

export async function recordPitchAppearance(tx: Prisma.TransactionClient, player: PitchRosterPlayer, teamId: number,
  date: Date, currentSeason: boolean) {
  if (!player.pitchApiId || player.footballDataId !== null) return
  const latestDate = player.pitchApiLastSeenAt
  const latest = latestDate && player.teams.find(team => (!team.from || team.from <= latestDate) &&
    (!team.to || team.to >= latestDate) && (team.rosterCurrent || +team.to! === +latestDate))
  if (!latestDate || date >= latestDate) {
    if (latest && latest.teamId === teamId) {
      await tx.playerTeam.update({ where: { id: latest.id }, data: { from: latest.from && latest.from < date ? latest.from : date,
        to: currentSeason ? null : date, rosterCurrent: currentSeason } })
    } else {
      if (latest && latest.rosterCurrent) await tx.playerTeam.update({ where: { id: latest.id }, data: { to: latestDate, rosterCurrent: false } })
      await tx.playerTeam.create({ data: { playerId: player.id, teamId, from: date, to: currentSeason ? null : date, rosterCurrent: currentSeason } })
    }
    await tx.player.update({ where: { id: player.id }, data: { pitchApiLastSeenAt: date } })
  } else if (!player.teams.some(team => team.teamId === teamId && (!team.from || team.from <= date) && (!team.to || team.to >= date))) {
    const intervening = player.teams.some(team => team.teamId !== teamId && team.from && team.from > date &&
      (!latest?.from || team.from < latest.from))
    if (latest?.teamId === teamId && !intervening) {
      await tx.playerTeam.update({ where: { id: latest.id }, data: { from: date } })
    } else {
      await tx.playerTeam.create({ data: { playerId: player.id, teamId, from: date, to: date, rosterCurrent: false } })
    }
  }
}

function isExpiredTransaction(error: unknown) {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'P2028') return false
  // P2028 also covers unrelated errors, e.g. an already committed transaction.
  return /expired transaction|transaction (?:has )?(?:expired|timed out)|timeout for this transaction/i.test(error.message)
}

export async function registerPitchIdentity(db: PrismaClient, fixture: CoverageFixture, teamId: number,
  details: NonNullable<ReturnType<typeof verifiedPitchProfile>>, currentSeason: boolean) {
  const register = async (tx: Prisma.TransactionClient) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(1725304)`
    const match = await tx.match.findUnique({ where: { id: fixture.id }, select: { id: true, utcDate: true, status: true,
      homeTeam: { select: { id: true, name: true } }, awayTeam: { select: { id: true, name: true } },
      score: { select: { homeTeamGoals: true, awayTeamGoals: true } } } })
    if (!match || match.status !== 'FINISHED' || fixtureFingerprint(match) !== fixtureFingerprint(fixture) ||
      ![match.homeTeam.id, match.awayTeam.id].includes(teamId)) return undefined
    const { player: profile, alias } = details
    const providerIds = [profile.pitchApiId, ...(alias ? [alias.sourceId] : [])]
    const existing = await tx.player.findMany({ where: { OR: [{ pitchApiId: { in: providerIds } },
      { pitchApiAliases: { some: { sourceId: { in: providerIds } } } }] }, select: pitchRosterSelect })
    if (existing.length > 1) return undefined
    let player = existing[0]
    if (player && nameKey(player.name) !== nameKey(profile.name) && (!alias || nameKey(player.name) !== nameKey(alias.name))) return undefined
    if (!player) {
      const roster = await tx.player.findMany({ where: { OR: [{ name: { equals: profile.name, mode: 'insensitive' } }, { teams: { some: { teamId } } }] },
        select: { name: true, teams: { select: { teamId: true } } } })
      if (possibleExistingPlayer(roster, profile.name, teamId) || (alias && possibleExistingPlayer(roster, alias.name, teamId))) return undefined
      player = await tx.player.create({ data: profile, select: pitchRosterSelect })
    }
    const aliases = [{ sourceId: profile.pitchApiId, name: profile.name }, ...(alias ? [alias] : [])].filter(row => row.sourceId !== player.pitchApiId)
    if (aliases.length) await tx.pitchApiPlayerAlias.createMany({ data: aliases.map(row => ({ ...row, playerId: player.id })), skipDuplicates: true })
    await recordPitchAppearance(tx, player, teamId, fixture.utcDate, currentSeason)
    return tx.player.findUniqueOrThrow({ where: { id: player.id }, select: pitchRosterSelect })
  }

  // Start a fresh transaction on each retry so the lock and all identity checks run again.
  const delays = [250, 500]
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(register, { timeout: 20_000 })
    } catch (error) {
      if (attempt >= delays.length || !isExpiredTransaction(error)) throw error
      console.warn(`PitchAPI identity transaction expired for match ${fixture.id}, retry ${attempt + 1}/${delays.length}`)
      await new Promise(resolve => setTimeout(resolve, delays[attempt]))
    }
  }
}
