import "server-only";
import { fetchProvider } from '@/lib/provider-timing'
import prisma from "@app/database/src/client";
import { Prisma } from "@app/database";
import {
  escapeSearchTerm,
  normalizePlayerSearchName,
  playerNameApostrophes,
  playerNameCharacters,
  playerNameMarks,
  playerNameReplacements,
  searchPlayerNames,
} from "@/lib/search";
import { isPlaceholderPlayerName } from "@/lib/data-source";
import { env } from "@/lib/env";
import { currentPremierLeagueTeamWhere, getCompetition, premierLeaguePlayerWhere, isPremierLeagueClub } from "@/lib/competition-seasons";
import { apiFootballPlayerPhoto } from "@/lib/player-photo";
import { matchesPlayerPosition, playerPositionGroup, type PlayerPositionFilter, type PlayerPositionGroup } from "@/lib/player-position";
import {
  apiFootballPlayerNameMatches,
  getApiFootballLeagueId,
  getApiFootballTeamSquad,
} from "@/lib/api-football";
import type { FootballDataPerson, FootballDataTeam, FootballDataTeamDetail } from "@/types/TypesBarrel";
import { MATCH_COVERAGE_KEY, readMatchCoverage } from "@app/database/src/match-coverage";
import { footballDataTeam, footballDataTeamList, isPremierLeaguePayload } from '@app/database/src/football-data-payload';

type PlayerSearchHit = {
  id: number;
  name: string;
  position: string;
  positionGroup: PlayerPositionGroup | null;
  shirtNumber: number | null;
  photo: string | null;
  nationality?: string | null;
  team: Pick<FootballDataTeam, "id" | "name" | "shortName" | "crest"> | null;
};

type PlayerSearchResult =
  | { data: { players: PlayerSearchHit[]; error?: never }; cache: "short" | "standard"; status?: never }
  | { data: { error: string; players?: never }; cache?: never; status: number };

async function fetchOfficialTeam(teamId: number) {
  try {
    const response = await fetchProvider(`${env.FOOTBALL_DATA_API_URL}/teams/${teamId}`, {
      redirect: "error",
      headers: { "X-Auth-Token": env.FOOTBALL_DATA_API_KEY },
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return { team: null, status: response.status };
    const result = footballDataTeam.safeParse(await response.json());
    if (!result.success || result.data.id !== teamId) return { team: null, status: 502 };
    const { id, name, shortName, crest, runningCompetitions, squad, players } = result.data;
    return { team: { id, name, shortName: shortName ?? undefined, crest, runningCompetitions,
      squad: squad ?? undefined, players: players ?? undefined }, status: response.status };
  } catch {
    return { team: null, status: 503 };
  }
}

function officialSquad(team: Pick<FootballDataTeamDetail, 'squad' | 'players'> | null) {
  const squad = team?.squad;
  const players = Array.isArray(squad) && squad.length ? squad : team?.players;
  return Array.isArray(players) ? players.filter((player) =>
    Number.isSafeInteger(player.id) && player.id > 0 && player.name?.trim() && !isPlaceholderPlayerName(player.name),
  ) : [];
}

async function recordedShirtNumbers(teamId: number, roster: ReadonlyArray<{ id: number; name: string }>) {
  const fixtures = await prisma.match.findMany({
    where: {
      status: "FINISHED", season: { isCurrent: true }, league: { name: "Premier League" },
      AND: [
        { OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] },
        { OR: [
          { rawData: { path: [MATCH_COVERAGE_KEY, "lineups"], not: Prisma.AnyNull } },
          { lineups: { some: { teamId, shirtNumber: { not: null } } } },
        ] },
      ],
    },
    select: {
      rawData: true,
      lineups: {
        where: { teamId, playerId: { in: roster.map((player) => player.id) }, shirtNumber: { not: null } },
        select: { playerId: true, shirtNumber: true },
      },
    },
    orderBy: [{ utcDate: "desc" }, { id: "desc" }],
    take: 12,
  });
  const numbers = new Map<number, number>();
  for (const fixture of fixtures) {
    for (const { playerId, shirtNumber } of fixture.lineups ?? []) {
      if (shirtNumber != null && shirtNumber >= 0 && !numbers.has(playerId)) numbers.set(playerId, shirtNumber);
    }
    const side = readMatchCoverage(fixture.rawData).lineups?.values.find((entry) => entry.teamId === teamId);
    for (const listed of side?.players ?? []) {
      if (typeof listed.shirtNumber !== "number" || !Number.isInteger(listed.shirtNumber) || listed.shirtNumber < 0) continue;
      const name = listed.name.replace(/&apos;|&#39;/g, "'");
      const candidates = roster.filter((player) => apiFootballPlayerNameMatches(name, player.name));
      if (candidates.length === 1 && !numbers.has(candidates[0].id)) numbers.set(candidates[0].id, listed.shirtNumber);
    }
  }
  return numbers;
}

async function searchTeamPlayers(teamId: number, query: string, limit: number, position?: PlayerPositionFilter): Promise<PlayerSearchResult> {
  const localTeam = await prisma.team.findUnique({
    where: { id: teamId, ...currentPremierLeagueTeamWhere },
    select: { id: true, name: true, shortName: true, crest: true, profileFetchedAt: true },
  });
  const official = localTeam?.profileFetchedAt ? { team: null, status: 200 } : await fetchOfficialTeam(teamId);

  const officialTeam = official.team && (isPremierLeagueClub(official.team) ||
    (localTeam && !official.team.runningCompetitions?.length)) ? official.team : null;
  if (!localTeam && !officialTeam) return { data: { error: "team not found" }, status: 404 };

  const localRoster = localTeam ? await prisma.player.findMany({
    where: { teams: { some: { teamId, to: null } } },
    select: {
      id: true, name: true, position: true, shirtNumber: true, photo: true, nationality: true, apiFootballId: true,
      pitchApiId: true, footballDataId: true,
      teams: { where: { teamId, to: null }, orderBy: [{ rosterCurrent: "desc" }, { from: { sort: "desc", nulls: "last" } }],
        take: 1, select: { shirtNumber: true, rosterCurrent: true } },
    },
    orderBy: { name: "asc" },
  }) : [];
  const localById = new Map(localRoster.map((player) => [player.id, player]));
  const localByOfficialId = new Map(localRoster.filter(player => player.footballDataId != null).map(player => [player.footballDataId, player.id]));
  const officialRoster = officialSquad(officialTeam).map(player => ({ ...player, id: localByOfficialId.get(player.id) ?? player.id }));
  // Seeded placeholder names should not be shown as a real roster.
  const knownPlayers = localRoster.filter((player) => !isPlaceholderPlayerName(player.name));
  const roster: FootballDataPerson[] = officialRoster.length ? [...officialRoster]
    : knownPlayers.filter((player) => player.teams?.[0]?.rosterCurrent !== false);
  const team = officialTeam ?? localTeam;

  if (!team || (roster.length === 0 && official.status !== 200 && official.status !== 404)) {
    return {
      data: { error: "Could not load this team roster from the football data provider" },
      status: official.status === 404 ? 404 : 503,
    };
  }

  const officialNames = new Set(roster.map(({ name }) => normalizePlayerSearchName(name)));
  const officialIds = new Set(officialRoster.map(({ id }) => id));
  const rosterIds = new Set(roster.map(({ id }) => id));
  const supplemental = knownPlayers.filter((player) =>
    !rosterIds.has(player.id) && !officialNames.has(normalizePlayerSearchName(player.name)),
  );
  const candidates = [...roster, ...supplemental];
  if (!searchPlayerNames(candidates, query).length) return { data: { players: [] }, cache: "short" };

  const leagueId = getApiFootballLeagueId("PL");
  const apiSquad = await getApiFootballTeamSquad(team.name, AbortSignal.timeout(5000), leagueId).catch(() => null);
  // Alternate squad entries are matched to profile IDs before display.
  const profiles = new Map<number, NonNullable<typeof apiSquad>>();
  for (const apiPlayer of apiSquad ?? []) {
    const mapped = knownPlayers.find((player) => player.apiFootballId === apiPlayer.id);
    const matches = mapped ? candidates.filter(({ id }) => id === mapped.id)
      : candidates.filter((player) => !localById.get(player.id)?.apiFootballId &&
        apiFootballPlayerNameMatches(apiPlayer.name, player.name));
    if (matches.length !== 1) continue;
    const id = matches[0].id;
    const linked = profiles.get(id) ?? [];
    linked.push(apiPlayer);
    profiles.set(id, linked);
  }

  roster.push(...supplemental.filter(player => profiles.get(player.id)?.length === 1 ||
    (player.pitchApiId && player.teams?.[0]?.rosterCurrent !== false)));
  const ranked = searchPlayerNames(roster, query);
  const additionalPositions = await getStoredPositions(ranked.filter(({ id }) => !localById.has(id)));

  const hits = ranked.map((player) => {
    const candidates = profiles.get(player.id);
    const apiPlayer = candidates?.length === 1 ? candidates[0] : null;
    const local = localById.get(player.id);
    return {
      id: player.id,
      name: player.name,
      position: apiPlayer?.position || player.position || local?.position || "",
      positionGroup: playerPositionGroup(local?.position ?? additionalPositions.get(player.id) ?? player.position, player.section),
      shirtNumber: (officialIds.has(player.id) ? player.shirtNumber : null) ?? apiPlayer?.number
        ?? local?.teams?.[0]?.shirtNumber ?? local?.shirtNumber ?? null,
      photo: apiFootballPlayerPhoto(local?.apiFootballId) ?? apiPlayer?.photo ?? player.photo ?? local?.photo ?? null,
      nationality: player.nationality ?? local?.nationality ?? null,
      team: { id: team.id, name: team.name, shortName: team.shortName, crest: team.crest },
    };
  }).filter((player) => matchesPlayerPosition(player.positionGroup, position)).slice(0, limit);
  if (localTeam && hits.some((player) => player.shirtNumber == null)) {
    const numbers = await recordedShirtNumbers(teamId, roster).catch(() => new Map<number, number>());
    for (const hit of hits) hit.shirtNumber ??= numbers.get(hit.id) ?? null;
  }
  return {
    data: { players: hits },
    cache: officialRoster.length ? "standard" : "short",
  };
}

type Competition = NonNullable<ReturnType<typeof getCompetition>>;

async function getStoredPositions(players: ReadonlyArray<{ id: number }>) {
  const rows = players.length ? await prisma.player.findMany({
    where: { id: { in: players.map(({ id }) => id) } },
    select: { id: true, position: true },
  }) : [];
  return new Map(rows.map(({ id, position }) => [id, position]));
}

async function findPlayerIds(name: string, limit: number, competition?: Competition, position?: PlayerPositionFilter) {
  const words = name.split(' ');
  const league = competition ? Prisma.sql`
    AND EXISTS (
      SELECT 1 FROM player_teams pt
      JOIN team_seasons ts ON ts."teamId" = pt."teamId"
      JOIN seasons s ON s.id = ts."seasonId"
      JOIN leagues l ON l.id = s."leagueId"
      WHERE pt."playerId" = p.id AND pt."to" IS NULL AND pt."rosterCurrent" AND s."isCurrent"
        AND (l.id = ${competition.id} OR l.name = ${competition.name})
    )` : Prisma.empty;
  const contains = words.map((word) => Prisma.sql`search_name LIKE ${`%${escapeSearchTerm(word)}%`}`);
  const wordStarts = words.map((word) => Prisma.sql`strpos(' ' || search_name, ${` ${word}`}) > 0`);
  const positionFilter = position === 'OUTFIELD' ? Prisma.sql`AND p.position <> 'GOALKEEPER'::"Position"`
    : position ? Prisma.sql`AND p.position = ${position}::"Position"` : Prisma.empty;
  return prisma.$queryRaw<{ id: number }[]>`
    SELECT p.id FROM players p
    CROSS JOIN LATERAL (
      SELECT trim(regexp_replace(regexp_replace(
        translate(regexp_replace(normalize(lower(p.name), NFKD), ${playerNameMarks}, '', 'g'),
          ${playerNameCharacters}, ${playerNameReplacements}), ${playerNameApostrophes}, '', 'g'), '[^[:alnum:]]+', ' ', 'g')) AS search_name
    ) names
    WHERE p.name !~* '\\m(Goalkeeper|Defender|Midfielder|Forward)\\s+[0-9]+$'
      AND ${Prisma.join(contains, ' AND ')} ${league}
      ${positionFilter}
    ORDER BY CASE WHEN search_name = ${name} THEN 0
      WHEN search_name LIKE ${`${escapeSearchTerm(name)}%`} THEN 1
      WHEN ${Prisma.join(wordStarts, ' AND ')} THEN 2 ELSE 3 END,
      p.name, p.id
    LIMIT ${limit}
  `;
}

async function searchOfficialCompetition(competition: Competition, query: string, limit: number, position?: PlayerPositionFilter): Promise<PlayerSearchResult> {
  try {
    const response = await fetchProvider(`${env.FOOTBALL_DATA_API_URL}/competitions/${competition.code}/teams`, {
      redirect: 'error', headers: { 'X-Auth-Token': env.FOOTBALL_DATA_API_KEY },
      next: { revalidate: 3600 }, signal: AbortSignal.timeout(5000),
    });
    if (response.ok) {
      const parsed = footballDataTeamList.safeParse(await response.json());
      if (!parsed.success || (parsed.data.competition && !isPremierLeaguePayload(parsed.data.competition))) {
        return { data: { error: 'Unexpected team list from provider' }, status: 502 };
      }
      const hits = new Map<number, PlayerSearchHit>();
      for (const { id, name, shortName, crest, squad, players } of parsed.data.teams) {
        for (const player of officialSquad({ squad: squad ?? undefined, players: players ?? undefined })) {
          hits.set(player.id, {
            id: player.id, name: player.name, position: player.position ?? '',
            positionGroup: playerPositionGroup(player.position, player.section),
            shirtNumber: player.shirtNumber ?? null, photo: player.photo ?? null, nationality: player.nationality,
            team: { id, name, shortName: shortName ?? undefined, crest },
          });
        }
      }
      const ranked = searchPlayerNames([...hits.values()], query);
      const storedPositions = await getStoredPositions(ranked);
      const players = ranked.map((player) => ({
        ...player,
        positionGroup: storedPositions.get(player.id) ?? player.positionGroup,
      })).filter((player) => matchesPlayerPosition(player.positionGroup, position)).slice(0, limit);
      return { data: { players }, cache: 'short' };
    }
  } catch {
    // The picker can retry if the competition's roster is temporarily unavailable.
  }
  return { data: { error: 'Could not load players for this competition' }, status: 503 };
}

export async function searchPlayers({
  query,
  limit,
  teamId,
  competition,
  position,
}: {
  query: string;
  limit: number;
  teamId?: number;
  competition?: string;
  position?: PlayerPositionFilter;
}): Promise<PlayerSearchResult> {
  if (competition && !getCompetition(competition)) return { data: { error: "Unsupported competition" }, status: 404 };
  if (teamId) return searchTeamPlayers(teamId, query, limit, position);

  const league = getCompetition(competition ?? null);
  const membership: Prisma.PlayerTeamWhereInput | undefined = league ? {
    to: null, rosterCurrent: true, team: { seasons: { some: { season: {
      isCurrent: true, league: { OR: [{ id: league.id }, { name: league.name }] },
    } } } },
  } : undefined;
  const searchName = normalizePlayerSearchName(query);
  if (query && !searchName) return { data: { players: [] }, cache: 'short' };
  const matches = searchName ? await findPlayerIds(searchName, limit, league, position) : undefined;
  if (matches?.length === 0) {
    return league ? searchOfficialCompetition(league, query, limit, position) : { data: { players: [] }, cache: 'short' };
  }

  const players = await prisma.player.findMany({
    where: {
      ...premierLeaguePlayerWhere,
      id: matches ? { in: matches.map(({ id }) => id) } : undefined,
      teams: membership ? { some: membership } : undefined,
      position: position === 'OUTFIELD' ? { not: 'GOALKEEPER' } : position,
    },
    select: {
      id: true,
      name: true,
      position: true,
      shirtNumber: true,
      photo: true,
      apiFootballId: true,
      teams: {
        where: membership ?? { to: null, rosterCurrent: true, team: currentPremierLeagueTeamWhere },
        orderBy: [{ to: { sort: 'desc', nulls: 'first' } }, { rosterCurrent: 'desc' }, { from: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
        take: 1,
        select: {
          team: {
            select: { id: true, name: true, shortName: true, crest: true },
          },
        },
      },
    },
    take: limit,
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });

  const byId = new Map(players.map((player) => [player.id, player]));
  const ordered = matches ? matches.flatMap(({ id }) => byId.get(id) ?? []) : players;
  const formatted = ordered.filter((player) => !isPlaceholderPlayerName(player.name) && (!membership || player.teams.length)).map((p) => ({
    id: p.id,
    name: p.name,
    position: p.position,
    positionGroup: p.position,
    shirtNumber: p.shirtNumber,
    photo: apiFootballPlayerPhoto(p.apiFootballId) ?? p.photo,
    team: p.teams[0]?.team
      ? {
          id: p.teams[0].team.id,
          name: p.teams[0].team.name,
          shortName: p.teams[0].team.shortName,
          crest: p.teams[0].team.crest,
        }
      : null,
  }));

  return league && !formatted.length ? searchOfficialCompetition(league, query, limit, position)
    : { data: { players: formatted }, cache: "short" };
}
