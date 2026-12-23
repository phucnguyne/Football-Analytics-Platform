import { premierLeagueMatchWhere } from '@/lib/competition-seasons'
import prisma from '@app/database/src/client'
import { fixtureFingerprint, readMatchCoverage, type CoverageBenchPlayer, type CoverageFixture, type MatchCoverage } from '@app/database/src/match-coverage'
import { apiFootballPlayerNameMatches } from '@/lib/api-football'
import { isPlaceholderPlayerName } from '@/lib/data-source'

const maxDatabaseId = 2_147_483_647

export async function linkSavedLineups(match: CoverageFixture & { rawData: unknown }, lineups: NonNullable<MatchCoverage['lineups']>) {
  const heatmap = readMatchCoverage(match.rawData).pitchApiHeatmap
  const verifiedPitch = lineups.source === 'pitch-api' && heatmap?.fingerprint === fixtureFingerprint(match) ? heatmap : undefined
  const [memberships, pitchPlayers] = await Promise.all([prisma.playerTeam.findMany({
    where: {
      teamId: { in: lineups.values.map(({ teamId }) => teamId) },
      AND: [
        { OR: [{ from: null }, { from: { lte: match.utcDate } }] },
        { OR: [{ to: null }, { to: { gte: match.utcDate } }] },
      ],
    },
    select: { teamId: true, player: { select: { id: true, name: true, apiFootballId: true, pitchApiId: true,
      pitchApiAliases: { select: { sourceId: true } } } } },
  }), verifiedPitch ? prisma.playerPitchPoint.findMany({
    where: { source: 'PITCH_API_ACTIONS', externalMatchId: String(match.id) },
    distinct: ['playerId', 'externalMatchId'],
    select: { externalId: true, playerId: true },
  }) : []])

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
      const pitchIds = typeof player.id === 'string' && verifiedPitch ? pitchPlayers.filter(point =>
        point.externalId.startsWith(`${verifiedPitch.matchId}:${player.id}:`)).map(point => point.playerId) : []
      const pitchIdentity = lineups.source === 'pitch-api' && typeof player.id === 'string'
        ? [...roster.values()].filter(candidate => candidate.pitchApiId === player.id ||
          candidate.pitchApiAliases?.some(alias => alias.sourceId === player.id)) : []
      return {
        ...player, name,
        profileId: (pitchIds.length === 1 ? pitchIds[0] : pitchIdentity.length === 1 ? pitchIdentity[0].id : verified?.id) ??
          (player.id != null ? `lineup-${match.id}-${lineup.teamId}-${player.id}` : undefined),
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
  const match = /^lineup-([1-9]\d*)-([1-9]\d*)-([1-9]\d*|p_[A-Za-z0-9]+)$/.exec(profileId)
  if (!match) return null
  const matchId = Number(match[1])
  const teamId = Number(match[2])
  const playerId = match[3].startsWith('p_') ? match[3] : Number(match[3])
  if (matchId > maxDatabaseId || teamId > maxDatabaseId || (typeof playerId === 'number' && !Number.isSafeInteger(playerId))) return null

  const teamSelect = { id: true, name: true, shortName: true, crest: true } as const
  const fixture = await prisma.match.findUnique({
    where: { id: matchId, ...premierLeagueMatchWhere },
    select: { rawData: true, homeTeam: { select: teamSelect }, awayTeam: { select: teamSelect } },
  })
  if (!fixture) return null
  const team = [fixture.homeTeam, fixture.awayTeam].find((candidate) => candidate.id === teamId)
  const lineup = readMatchCoverage(fixture.rawData).lineups?.values.find((entry) => entry.teamId === teamId)
  const player = lineup?.players.find((entry) => entry.id === playerId) ?? lineup?.bench?.find((entry) => entry.id === playerId)
  if (!team || !player) return null
  return { ...player, id: profileId, name: player.name.replace(/&apos;|&#39;/g, "'"), teams: [team], lineupMatchId: matchId }
}
