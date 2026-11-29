import "server-only";
import prisma from "@app/database/src/client";
import { Prisma } from "@app/database";
import { escapeSearchTerm } from "@/lib/search";
import { isPlaceholderPlayerName } from "@/lib/data-source";
import { env } from "@/lib/env";
import {
  apiFootballPlayerNameMatches,
  getApiFootballLeagueId,
  getApiFootballTeamSquad,
} from "@/lib/api-football";
import type { FootballDataTeam, FootballDataTeamDetail } from "@/types/TypesBarrel";
import { MATCH_COVERAGE_KEY, readMatchCoverage } from "@app/database/src/match-coverage";

type PlayerSearchHit = {
  id: number;
  name: string;
  position: string;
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
    const response = await fetch(`${env.FOOTBALL_DATA_API_URL}/teams/${teamId}`, {
      redirect: "error",
      headers: { "X-Auth-Token": env.FOOTBALL_DATA_API_KEY },
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(5000),
    });
    return {
      team: response.ok ? (await response.json() as FootballDataTeamDetail) : null,
      status: response.status,
    };
  } catch {
    return { team: null, status: 503 };
  }
}

async function recordedShirtNumbers(teamId: number, roster: ReadonlyArray<{ id: number; name: string }>) {
  const fixtures = await prisma.match.findMany({
    where: {
      status: "FINISHED", season: { isCurrent: true },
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

async function searchTeamPlayers(teamId: number, query: string, limit: number, competition?: string): Promise<PlayerSearchResult> {
  const [localTeam, official] = await Promise.all([
    prisma.team.findUnique({
      where: { id: teamId },
      select: { id: true, name: true, shortName: true, crest: true },
    }),
    fetchOfficialTeam(teamId),
  ]);

  const localRoster = localTeam ? await prisma.player.findMany({
    where: { teams: { some: { teamId } } },
    select: {
      id: true, name: true, position: true, shirtNumber: true, photo: true, nationality: true,
      teams: { where: { teamId, to: null, shirtNumber: { not: null } }, orderBy: { from: { sort: "desc", nulls: "last" } },
        take: 1, select: { shirtNumber: true } },
    },
    orderBy: { name: "asc" },
  }) : [];
  const localById = new Map(localRoster.map((player) => [player.id, player]));
  const squad = official.team?.squad;
  const players = official.team?.players;
  const officialRoster = (Array.isArray(squad) && squad.length ? squad : Array.isArray(players) ? players : [])
    .filter((player) => Number.isInteger(player.id) && player.id > 0 && player.name?.trim());
  // Seeded placeholder names should not be shown as a real roster.
  const knownPlayers = localRoster.filter((player) => !isPlaceholderPlayerName(player.name));
  const roster = officialRoster.length ? officialRoster : knownPlayers;
  const team = official.team ?? localTeam;

  if (!team || (roster.length === 0 && official.status !== 200 && official.status !== 404)) {
    return {
      data: { error: "Could not load this team roster from the football data provider" },
      status: official.status === 404 ? 404 : 503,
    };
  }

  const queryLower = query.toLocaleLowerCase();
  const visible = roster.filter((player) => player.name.toLocaleLowerCase().includes(queryLower)).slice(0, limit);
  if (!visible.length) return { data: { players: [] }, cache: "short" };

  const providerCompetitions = official.team?.runningCompetitions ?? [];
  const domesticLeague = providerCompetitions.find(({ code }) => code && code !== "CL" && code !== "WC" && getApiFootballLeagueId(code));
  const leagueId = getApiFootballLeagueId(domesticLeague?.code ?? competition ?? "PL");
  const apiSquad = await getApiFootballTeamSquad(team.name, AbortSignal.timeout(5000), leagueId).catch(() => null);
  // IDs from API-Football are in a different namespace. Only use unambiguous
  // name matches to enrich players who already have a profile-compatible ID.
  const profiles = new Map<number, NonNullable<typeof apiSquad>>();
  for (const apiPlayer of apiSquad ?? []) {
    const matches = roster.filter((player) => apiFootballPlayerNameMatches(apiPlayer.name, player.name));
    if (matches.length !== 1) continue;
    const id = matches[0].id;
    const candidates = profiles.get(id) ?? [];
    candidates.push(apiPlayer);
    profiles.set(id, candidates);
  }

  const hits = visible.map((player) => {
    const candidates = profiles.get(player.id);
    const apiPlayer = candidates?.length === 1 ? candidates[0] : null;
    const local = localById.get(player.id);
    return {
      id: player.id,
      name: player.name,
      position: apiPlayer?.position || player.position || local?.position || "",
      shirtNumber: (officialRoster.length ? player.shirtNumber : null) ?? apiPlayer?.number
        ?? local?.teams?.[0]?.shirtNumber ?? local?.shirtNumber ?? null,
      photo: apiPlayer?.photo ?? player.photo ?? local?.photo ?? null,
      nationality: player.nationality ?? local?.nationality ?? null,
      team: { id: team.id, name: team.name, shortName: team.shortName, crest: team.crest },
    };
  });
  if (localTeam && hits.some((player) => player.shirtNumber == null)) {
    const numbers = await recordedShirtNumbers(teamId, roster).catch(() => new Map<number, number>());
    for (const hit of hits) hit.shirtNumber ??= numbers.get(hit.id) ?? null;
  }
  return {
    data: { players: hits },
    cache: officialRoster.length ? "standard" : "short",
  };
}

export async function searchPlayers({
  query,
  limit,
  teamId,
  competition,
}: {
  query: string;
  limit: number;
  teamId?: number;
  competition?: string;
}): Promise<PlayerSearchResult> {
  if (teamId) return searchTeamPlayers(teamId, query, limit, competition);

  const players = await prisma.player.findMany({
    where: query
      ? {
          name: {
            contains: escapeSearchTerm(query),
            mode: "insensitive",
          },
        }
      : undefined,
    select: {
      id: true,
      name: true,
      position: true,
      shirtNumber: true,
      photo: true,
      teams: {
        select: {
          team: {
            select: { id: true, name: true, shortName: true, crest: true },
          },
        },
      },
    },
    take: limit,
    orderBy: {
      name: "asc",
    },
  });

  const formatted = players.filter((player) => !isPlaceholderPlayerName(player.name)).map((p) => ({
    id: p.id,
    name: p.name,
    position: p.position,
    shirtNumber: p.shirtNumber,
    photo: p.photo,
    team: p.teams[0]?.team
      ? {
          id: p.teams[0].team.id,
          name: p.teams[0].team.name,
          shortName: p.teams[0].team.shortName,
          crest: p.teams[0].team.crest,
        }
      : null,
  }));

  return { data: { players: formatted }, cache: "short" };
}
