import { premierLeagueMatchWhere } from '@/lib/competition-seasons'
import "server-only";
import { unstable_cache } from "next/cache";
import prisma from "@app/database/src/client";
import { toMatchDetailResponse } from "@/lib/db-helpers";
import { computeMatchProbabilities } from "@/lib/poisson";
import { fitPremierLeagueParameters, premierLeagueExpectedGoals } from "@/lib/epl-poisson";
import { shareInFlight } from "@/lib/in-flight";
import { timePredictionFit } from "@/lib/provider-timing";
import { getHistoricalPremierLeagueMatchById } from "@/lib/football-data-uk";
import { MATCH_COVERAGE_KEY, matchFixture, readVerifiedMatchCards } from "@app/database/src/match-coverage";
import type { MatchFormResult, MatchPredictionInputs } from "@/types/football-data";

const DETAILS_FETCHED_AT = "__matchDetailsFetchedAt";
const LEAGUE_PREDICTION_REFRESH_SECONDS = 300;
const RECENT_FORM_REFRESH_SECONDS = 30;

function estimateCards(results: { rawData: unknown }[]): NonNullable<MatchPredictionInputs["cards"]> {
  const snapshots = results.map(({ rawData }) => readVerifiedMatchCards(rawData));
  const estimates: NonNullable<MatchPredictionInputs["cards"]> = {};
  for (const key of ["yellowCards", "redCards"] as const) {
    const counts = snapshots.flatMap((entry) => {
      const pair = entry?.values[key];
      return entry && pair && pair.home != null && pair.away != null &&
        Number.isInteger(pair.home) && Number.isInteger(pair.away) && pair.home >= 0 && pair.away >= 0
        ? [{ cards: pair.home + pair.away, source: entry.source }] : [];
    });
    if (counts.length >= 10) estimates[key] = {
      average: counts.reduce((total, row) => total + row.cards, 0) / counts.length,
      matches: counts.length, sources: [...new Set(counts.map(({ source }) => source))].sort(),
    };
  }
  return estimates;
}

const pendingSeasonDiscipline = new Map<string, Promise<NonNullable<MatchPredictionInputs["cards"]>>>();
const getSeasonDiscipline = unstable_cache(
  (leagueId: number, seasonId: number, cutoff: number) =>
    shareInFlight(pendingSeasonDiscipline, `${leagueId}:${seasonId}:${cutoff}`, async () => {
      // Fetch only the card snapshots. Whole match JSON also contains shot
      // coordinates, lineups and pass graphs, which are irrelevant to the fit.
      const results = await prisma.$queryRaw<{ rawData: unknown }[]>`
        SELECT jsonb_build_object(${MATCH_COVERAGE_KEY}::text, jsonb_build_object(
          'discipline', m."rawData" -> ${MATCH_COVERAGE_KEY}::text -> 'discipline',
          'statistics', m."rawData" -> ${MATCH_COVERAGE_KEY}::text -> 'statistics'
        )) AS "rawData"
        FROM matches m JOIN match_scores s ON s."matchId" = m.id
        WHERE m."leagueId" = ${leagueId} AND m."seasonId" = ${seasonId}
          AND m.status = 'FINISHED' AND m."utcDate" < ${new Date(cutoff)}
        ORDER BY m."utcDate" DESC, m.id DESC LIMIT 200
      `;
      return estimateCards(results);
    }),
  ["epl-season-discipline-v1"],
  { revalidate: LEAGUE_PREDICTION_REFRESH_SECONDS },
);

const pendingPremierLeagueFits = new Map<string, Promise<ReturnType<typeof fitPremierLeagueParameters>>>();
const getPremierLeagueModel = unstable_cache(
  (leagueId: number, day: string) => shareInFlight(pendingPremierLeagueFits, `${leagueId}:${day}`, async () => {
    const cutoff = new Date(day);
    const results = await prisma.match.findMany({
      where: { leagueId, status: "FINISHED", utcDate: { lt: cutoff }, score: { isNot: null } },
      select: {
        utcDate: true, homeTeam: { select: { name: true } }, awayTeam: { select: { name: true } },
        score: { select: { homeTeamGoals: true, awayTeamGoals: true } },
      },
    });
    return timePredictionFit(() => fitPremierLeagueParameters(results.flatMap(({ utcDate, homeTeam, awayTeam, score }) => score ? [{
      date: utcDate, home: homeTeam.name, away: awayTeam.name,
      homeGoals: score.homeTeamGoals, awayGoals: score.awayTeamGoals,
    }] : []), cutoff));
  }),
  ["premier-league-prediction-model-v1"],
  { revalidate: 300 },
);

async function getRecentForm(teamId: number, matchId: number, before: Date): Promise<MatchFormResult[]> {
  const teamSelect = { id: true, name: true, shortName: true, crest: true } as const;
  const matches = await prisma.match.findMany({
    where: {
      id: { not: matchId },
      status: "FINISHED",
      utcDate: { lt: before },
      score: { isNot: null },
      OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }],
    },
    select: {
      id: true, utcDate: true,
      homeTeam: { select: teamSelect }, awayTeam: { select: teamSelect },
      score: { select: { homeTeamGoals: true, awayTeamGoals: true } },
    },
    orderBy: [{ utcDate: "desc" }, { id: "desc" }],
    take: 5,
  });
  return matches.flatMap(({ id, utcDate, homeTeam, awayTeam, score }) => {
    if (!score) return [];
    const atHome = homeTeam.id === teamId;
    return [{
      id, utcDate: utcDate.toISOString(), opponent: atHome ? awayTeam : homeTeam,
      scored: atHome ? score.homeTeamGoals : score.awayTeamGoals,
      conceded: atHome ? score.awayTeamGoals : score.homeTeamGoals,
    }];
  });
}

const pendingRecentForm = new Map<string, Promise<MatchFormResult[]>>();
const getCachedRecentForm = unstable_cache(
  (teamId: number, matchId: number, before: string) => shareInFlight(pendingRecentForm,
    `${teamId}:${matchId}:${before}`, () => getRecentForm(teamId, matchId, new Date(before))),
  ["match-recent-form-v1"], { revalidate: RECENT_FORM_REFRESH_SECONDS },
);

export async function getMatchDetail(matchId: number) {
  if (matchId > 0) return getStoredMatchDetail(matchId);
  const knownTeams = await prisma.team.findMany({
    select: { id: true, name: true, shortName: true, crest: true },
  });
  const historicalMatch = await getHistoricalPremierLeagueMatchById(matchId, knownTeams);
  if (!historicalMatch) return { data: { error: "historical match not found" }, status: 404 };

  if (historicalMatch.status === "FINISHED") {
    const date = historicalMatch.utcDate.slice(0, 10);
    const start = new Date(`${date}T00:00:00Z`);
    const candidates = await prisma.match.findMany({
      where: {
        league: { name: "Premier League" }, status: "FINISHED", score: { isNot: null },
        season: { year: historicalMatch.season.id },
        utcDate: { gte: start, lt: new Date(start.getTime() + 86_400_000) },
      },
      select: {
        id: true, utcDate: true,
        homeTeam: { select: { id: true, name: true, shortName: true } },
        awayTeam: { select: { id: true, name: true, shortName: true } },
        score: { select: { homeTeamGoals: true, awayTeamGoals: true } },
      },
    }).catch(() => []);
    const matches = candidates.filter((candidate) => matchFixture(candidate, {
      date: historicalMatch.utcDate, home: historicalMatch.homeTeam.name, away: historicalMatch.awayTeam.name,
      score: historicalMatch.score.fullTime,
    }, false));
    if (matches.length === 1) {
      const result = await getStoredMatchDetail(matches[0].id);
      if (!result.status) return {
        data: { ...result.data, statistics: historicalMatch.statistics, source: historicalMatch.source },
        cache: "historical" as const,
        status: undefined,
      };
    }
  }
  return { data: historicalMatch, cache: "historical" as const, status: undefined };
}

async function getStoredMatchDetail(matchId: number) {
  const match = await prisma.match.findUnique({
    where: { id: matchId, ...premierLeagueMatchWhere },
    select: {
      id: true,
      utcDate: true,
      status: true,
      minute: true,
      matchday: true,
      stage: true,
      lastUpdated: true,
      leagueId: true,
      seasonId: true,
      homeTeamId: true,
      awayTeamId: true,
      rawData: true,
      winProbHome: true,
      winProbDraw: true,
      winProbAway: true,
      winProbKey: true,
      homeTeam: {
        select: {
          id: true,
          name: true,
          shortName: true,
          crest: true,
          founded: true,
          venue: true,
        },
      },
      awayTeam: {
        select: {
          id: true,
          name: true,
          shortName: true,
          crest: true,
          founded: true,
          venue: true,
        },
      },
      score: {
        select: {
          winner: true,
          duration: true,
          homeTeamGoals: true,
          awayTeamGoals: true,
          homeTeamGoalsHT: true,
          awayTeamGoalsHT: true,
          scoreExtraTimeHome: true,
          scoreExtraTimeAway: true,
          scorePenaltyHome: true,
          scorePenaltyAway: true,
        },
      },
      league: { select: { id: true, name: true, emblem: true } },
      events: {
        select: {
          type: true,
          minute: true,
          minuteExtra: true,
          team: true,
          xG: true,
          x: true,
          y: true,
          player: { select: { id: true, name: true } },
          relatedPlayer: { select: { id: true, name: true } },
        },
        orderBy: { minute: "asc" },
      },
      lineups: {
        select: {
          teamId: true,
          playerId: true,
          isStarter: true,
          position: true,
          shirtNumber: true,
          player: { select: { id: true, name: true } },
        },
      },
    },
  });

  if (!match || match.league.name !== "Premier League") return { data: { error: "match not found" }, status: 404 };

  const rawData = match.rawData && typeof match.rawData === "object" && !Array.isArray(match.rawData)
    ? match.rawData : null;
  const detailsAlreadyFetched = Boolean(rawData?.[DETAILS_FETCHED_AT]);
  const now = Date.now();
  const { status } = match;
  const upcoming = (status === "SCHEDULED" || status === "TIMED") && match.utcDate.getTime() > now;
  const before = new Date(Math.min(match.utcDate.getTime(), now));
  const formBefore = upcoming ? new Date(now - now % (RECENT_FORM_REFRESH_SECONDS * 1000)) : before;
  const recent = (teamId: number) => upcoming || status === "FINISHED"
    ? getCachedRecentForm(teamId, matchId, formBefore.toISOString())
    : getRecentForm(teamId, matchId, before);
  const [home, away] = await Promise.all([
    recent(match.homeTeamId).catch(() => []),
    recent(match.awayTeamId).catch(() => []),
  ]);

  const cachedDetail = detailsAlreadyFetched ? { ...rawData } : {};
  delete cachedDetail[DETAILS_FETCHED_AT];
  delete cachedDetail[MATCH_COVERAGE_KEY];
  const detail = toMatchDetailResponse(match);
  const result = {
    ...cachedDetail, ...detail,
    score: match.score ? detail.score : cachedDetail.score ?? detail.score,
    competition: cachedDetail.competition ?? detail.competition,
    recentForm: { home, away },
  };

  let prediction = null;
  let predictionInputs: MatchPredictionInputs | undefined;
  if (upcoming) {
    // The UTC day controls both the cache key and the fit's historical cutoff.
    const day = new Date(now).toISOString().slice(0, 10);
    const windowMs = LEAGUE_PREDICTION_REFRESH_SECONDS * 1000;
    const [model, discipline] = await Promise.all([
      getPremierLeagueModel(match.leagueId, day).catch(() => timePredictionFit(() => fitPremierLeagueParameters([], new Date(day)))),
      match.seasonId == null ? null : getSeasonDiscipline(match.leagueId, match.seasonId, now - now % windowMs).catch(() => null),
    ]);
    if (model) {
      const goals = premierLeagueExpectedGoals(model, match.homeTeam.name, match.awayTeam.name);
      prediction = computeMatchProbabilities(goals.home, goals.away, 15);
      predictionInputs = {
        expectedGoals: goals, historyMatches: model.historyMatches, cutoff: new Date(day).toISOString(),
        source: "premier-league-history", cards: discipline ?? undefined,
      };
    }
  }

  return {
    data: { ...result, prediction, ...(predictionInputs && { predictionInputs }) },
    cache: status === "FINISHED" ? "finished" as const
      : status === "IN_PLAY" || status === "PAUSED" ? "live" as const
      : upcoming && match.utcDate.getTime() - now > 60_000 ? "upcoming" as const : undefined,
  };
}
