import prisma from '@app/database/src/client'
import { readMatchCoverage, type CoverageBenchPlayer, type MatchCoverage } from '@app/database/src/match-coverage'
import { apiFootballPlayerNameMatches } from '@/lib/api-football'
import { isPlaceholderPlayerName } from '@/lib/data-source'

const maxDatabaseId = 2_147_483_647

export async function linkSavedLineups(match: { id: number; utcDate: Date }, lineups: NonNullable<MatchCoverage['lineups']>) {
  const memberships = await prisma.playerTeam.findMany({
    where: {
      teamId: { in: lineups.values.map(({ teamId }) => teamId) },
      AND: [
        { OR: [{ from: null }, { from: { lte: match.utcDate } }] },
        { OR: [{ to: null }, { to: { gte: match.utcDate } }] },
      ],
    },
    select: { teamId: true, player: { select: { id: true, name: true, apiFootballId: true } } },
  })

  return lineups.values.map((lineup) => {
    const roster = new Map(memberships
      .filter(({ teamId, player }) => teamId === lineup.teamId && !isPlaceholderPlayerName(player.name))
      .map(({ player }) => [player.id, player]))
    function linkPlayer<T extends CoverageBenchPlayer>(player: T) {
      const name = player.name.replace(/&apos;|&#39;/g, "'")
      const candidates = [...roster.values()].filter((candidate) =>
        apiFootballPlayerNameMatches(name, candidate.name))
      const exactId = candidates.find((candidate) =>
        (lineups.source === 'api-football' && player.id != null && candidate.apiFootballId === player.id) ||
        (lineups.source === 'statsbomb-open-data' && candidate.id === player.id))
      const verified = exactId ?? (candidates.length === 1 ? candidates[0] : undefined)
      return {
        ...player, name,
        profileId: verified?.id ?? (player.id != null ? `lineup-${match.id}-${lineup.teamId}-${player.id}` : undefined),
      }
    }
    return {
      ...lineup,
      players: lineup.players.map(linkPlayer),
      ...(lineup.bench && { bench: lineup.bench.map(linkPlayer) }),
    }
  })
}

export async function getLineupPlayerProfile(profileId: string) {
  const match = /^lineup-([1-9]\d*)-([1-9]\d*)-([1-9]\d*)$/.exec(profileId)
  if (!match) return null
  const [matchId, teamId, playerId] = match.slice(1).map(Number)
  if (matchId > maxDatabaseId || teamId > maxDatabaseId || !Number.isSafeInteger(playerId)) return null

  const teamSelect = { id: true, name: true, shortName: true, crest: true } as const
  const fixture = await prisma.match.findUnique({
    where: { id: matchId },
    select: { rawData: true, homeTeam: { select: teamSelect }, awayTeam: { select: teamSelect } },
  })
  if (!fixture) return null
  const team = [fixture.homeTeam, fixture.awayTeam].find((candidate) => candidate.id === teamId)
  const lineup = readMatchCoverage(fixture.rawData).lineups?.values.find((entry) => entry.teamId === teamId)
  const player = lineup?.players.find((entry) => entry.id === playerId) ?? lineup?.bench?.find((entry) => entry.id === playerId)
  if (!team || !player) return null
  return { ...player, id: profileId, name: player.name.replace(/&apos;|&#39;/g, "'"), teams: [team], lineupMatchId: matchId }
}
