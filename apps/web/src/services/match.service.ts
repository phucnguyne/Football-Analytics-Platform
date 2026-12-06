import "server-only";
import { unstable_cache } from "next/cache";
import prisma from "@app/database/src/client";
import { toMatchDetailResponse } from "@/lib/db-helpers";
import { computeTeamStrengths, computeMatchProbabilities } from "@/lib/poisson";
import { fitPremierLeagueParameters, premierLeagueExpectedGoals, PREMIER_LEAGUE_ID } from "@/lib/epl-poisson";
import { shareInFlight } from "@/lib/in-flight";
import { timePredictionFit } from "@/lib/provider-timing";
import { getHistoricalPremierLeagueMatchById } from "@/lib/football-data-uk";
import { MATCH_COVERAGE_KEY, matchFixture } from "@app/database/src/match-coverage";
import type { MatchFormResult } from "@/types/football-data";

const DETAILS_FETCHED_AT = "__matchDetailsFetchedAt";

const getRecentFinishedMatches = unstable_cache(
  () =>
    prisma.match.findMany({
      where: { status: "FINISHED" },
      select: {
        homeTeamId: true,
        awayTeamId: true,
        score: { select: { homeTeamGoals: true, awayTeamGoals: true } },
      },
      orderBy: { utcDate: "desc" },
      take: 200,
    }),
  ["recent-finished-matches-for-prediction"],
  { revalidate: 300 },
);

const pendingPremierLeagueFits = new Map<string, Promise<ReturnType<typeof fitPremierLeagueParameters>>>();
const getPremierLeagueModel = unstable_cache(
  (day: string) => shareInFlight(pendingPremierLeagueFits, day, async () => {
    const cutoff = new Date(day);
    const results = await prisma.match.findMany({
      where: { leagueId: PREMIER_LEAGUE_ID, status: "FINISHED", utcDate: { lt: cutoff }, score: { isNot: null } },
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

/**
 * Compute Poisson win-probability for a scheduled match and persist it
 * so subsequent requests skip the DB query.
 */
async function computeAndCachePrediction(
  matchId: number,
  homeTeamId: number,
  awayTeamId: number,
): Promise<{ homeWin: number; draw: number; awayWin: number } | null> {
  try {
    // Use up to the last 38 finished league matches for team-strength calculation
    const finishedMatches = await getRecentFinishedMatches();

    const result = computeTeamStrengths(finishedMatches);
    if (!result) return null;

    const { strengths, leagueAvgHome, leagueAvgAway } = result;

    const homeS = strengths[homeTeamId] ?? { has: 1, hds: 1, aas: 1, ads: 1 };
    const awayS = strengths[awayTeamId] ?? { has: 1, hds: 1, aas: 1, ads: 1 };

    const lambdaHome = homeS.has * awayS.ads * leagueAvgHome;
    const lambdaAway = awayS.aas * homeS.hds * leagueAvgAway;

    const probs = computeMatchProbabilities(lambdaHome, lambdaAway);

    // Persist so we don't recompute on every request
    await prisma.match.update({
      where: { id: matchId },
      data: {
        winProbHome: probs.homeWin,
        winProbDraw: probs.draw,
        winProbAway: probs.awayWin,
      },
    });

    return probs;
  } catch (err) {
    console.warn("[Prediction] Failed to compute prediction:", err);
    return null;
  }
}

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
    where: { id: matchId },
    select: {
      id: true,
      utcDate: true,
      status: true,
      minute: true,
      matchday: true,
      stage: true,
      lastUpdated: true,
      homeTeamId: true,
      awayTeamId: true,
      rawData: true,
      winProbHome: true,
      winProbDraw: true,
      winProbAway: true,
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

  if (!match) return { data: { error: "match not found" }, status: 404 };

  const rawData = match.rawData && typeof match.rawData === "object" && !Array.isArray(match.rawData)
    ? match.rawData : null;
  const detailsAlreadyFetched = Boolean(rawData?.[DETAILS_FETCHED_AT]);
  const now = Date.now();
  const { status } = match;
  const before = new Date(Math.min(match.utcDate.getTime(), now));
  const [home, away] = await Promise.all([
    getRecentForm(match.homeTeamId, matchId, before).catch(() => []),
    getRecentForm(match.awayTeamId, matchId, before).catch(() => []),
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

  const upcoming = (status === "SCHEDULED" || status === "TIMED") && match.utcDate.getTime() > now;
  const usePremierLeagueModel = match.league.id === PREMIER_LEAGUE_ID && upcoming;
  let premierLeaguePrediction = null;
  if (usePremierLeagueModel) {
    // The UTC day controls both the cache key and the fit's historical cutoff.
    const day = new Date(now).toISOString().slice(0, 10);
    const model = await getPremierLeagueModel(day).catch(() =>
      timePredictionFit(() => fitPremierLeagueParameters([], new Date(day))));
    if (model) {
      const goals = premierLeagueExpectedGoals(model, match.homeTeam.name, match.awayTeam.name);
      premierLeaguePrediction = computeMatchProbabilities(goals.home, goals.away, 15);
    }
  }

  const prediction = !upcoming ? null : usePremierLeagueModel ? premierLeaguePrediction : result.prediction ??
    await computeAndCachePrediction(
      matchId,
      match.homeTeamId,
      match.awayTeamId,
    );
  return {
    data: { ...result, prediction },
    cache: status === "FINISHED" ? "finished" as const
      : status === "IN_PLAY" || status === "PAUSED" ? "live" as const : undefined,
  };
}
