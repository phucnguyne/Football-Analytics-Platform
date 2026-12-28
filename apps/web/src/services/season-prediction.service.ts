import "server-only";
import { fetchProvider as fetchBudgetedProvider } from '@/lib/provider-timing'
import { env } from "@/lib/env";
import { fitPremierLeaguePoisson, FORM_HALF_LIFE_DAYS, PRIOR_MATCHES, type ScoredLeagueFixture } from "@/lib/epl-poisson";
import { getCompetitionStandings } from "@/services/standings.service";

const SIMULATIONS = 10_000;
const TOP_FOUR_PLACES = 4;
const RELEGATION_PLACES = 3;
const COMPETITION_CODE = "PL";
const REMAINING_STATUSES = new Set(["SCHEDULED", "TIMED", "POSTPONED", "IN_PLAY", "PAUSED"]);

interface ProviderTeam {
  id: number;
  name: string;
  shortName?: string;
  crest?: string | null;
}

interface ProviderMatch {
  utcDate: string;
  status: string;
  homeTeam: ProviderTeam;
  awayTeam: ProviderTeam;
  score?: { fullTime?: { home?: number | null; away?: number | null } };
}

interface TeamStats {
  teamId: number;
  name: string;
  shortName: string;
  crest: string | null;
  currentPoints: number;
  currentPlayed: number;
  currentGF: number;
  currentGA: number;
}

async function fetchProvider<T>(endpoint: string): Promise<T> {
  const response = await fetchBudgetedProvider(`${env.FOOTBALL_DATA_API_URL}${endpoint}`, {
    redirect: 'error',
    headers: { "X-Auth-Token": env.FOOTBALL_DATA_API_KEY },
    next: { revalidate: 300 },
  });

  if (!response.ok) {
    throw new Error(
      `Football-data.org ${endpoint} request failed: ${response.status}`,
    );
  }

  return response.json() as Promise<T>;
}

function poissonSample(lambda: number): number {
  const threshold = Math.exp(-lambda);
  let probability = 1;
  let goals = 0;

  do {
    goals++;
    probability *= Math.random();
  } while (probability > threshold);

  return goals - 1;
}

export async function getSeasonPrediction() {
  const competition = await fetchProvider<{
    name: string;
    currentSeason?: { startDate: string };
  }>(`/competitions/${COMPETITION_CODE}`);
  const currentSeason = competition.currentSeason;

  if (!currentSeason?.startDate) {
    return {
      data: {
        error:
          "Football-data.org did not return a current Premier League season",
      },
      status: 503,
    };
  }

  const season = new Date(currentSeason.startDate).getUTCFullYear();
  const [data, standings] = await Promise.all([
    fetchProvider<{ matches?: ProviderMatch[] }>(`/competitions/${COMPETITION_CODE}/matches?season=${season}`),
    getCompetitionStandings(COMPETITION_CODE, new URLSearchParams({ seasonYear: String(season) })).catch(() => null),
  ]);
  const matches = data.matches ?? [];
  const stats = new Map<number, TeamStats>();

  const ensureTeam = (team: ProviderTeam) => {
    const existing = stats.get(team.id);
    if (existing) return existing;

    const teamStats: TeamStats = {
      teamId: team.id,
      name: team.name,
      shortName: team.shortName || team.name,
      crest: team.crest ?? null,
      currentPoints: 0,
      currentPlayed: 0,
      currentGF: 0,
      currentGA: 0,
    };
    stats.set(team.id, teamStats);
    return teamStats;
  };

  for (const match of matches) {
    ensureTeam(match.homeTeam);
    ensureTeam(match.awayTeam);
  }

  const completed: ScoredLeagueFixture[] = [];
  const now = Date.now();
  for (const match of matches) {
    const homeGoals = match.score?.fullTime?.home;
    const awayGoals = match.score?.fullTime?.away;
    if (match.status !== "FINISHED" || homeGoals == null || awayGoals == null)
      continue;

    const home = ensureTeam(match.homeTeam);
    const away = ensureTeam(match.awayTeam);
    completed.push({
      date: match.utcDate, home: home.name, away: away.name, homeGoals, awayGoals,
    });

    home.currentPlayed++;
    away.currentPlayed++;
    home.currentGF += homeGoals;
    home.currentGA += awayGoals;
    away.currentGF += awayGoals;
    away.currentGA += homeGoals;

    if (homeGoals > awayGoals) home.currentPoints += 3;
    else if (homeGoals < awayGoals) away.currentPoints += 3;
    else {
      home.currentPoints++;
      away.currentPoints++;
    }
  }

  if (completed.length === 0 || stats.size === 0) {
    return {
      data: {
        error:
          "No completed current-season Premier League matches are available",
      },
      status: 400,
    };
  }

  const model = fitPremierLeaguePoisson(completed, new Date(now));
  if (!model) return { data: { error: "Prediction history is unavailable" }, status: 503 };
  // A postponed or unconfirmed fixture can still carry its original kickoff.
  // Fixtures in progress keep using the pre-match model until full time.
  const remaining = matches.filter((match) => REMAINING_STATUSES.has(match.status))
    .map((match) => ({ ...match, expected: model.expectedGoals(match.homeTeam.name, match.awayTeam.name) }));
  const { leagueAvgHome, leagueAvgAway } = model;
  const teamList = [...stats.values()];
  const official = standings?.data && 'standings' in standings.data
    ? standings.data.standings?.find((group) => group.type === 'TOTAL')?.table
    : undefined;
  const table = new Map(official?.map((row) => [row.team.id, row]));
  const completeTable = table.size === stats.size && teamList.every(({ teamId }) => table.has(teamId));
  // Only seed the simulations from a table that accounts for the same finished fixtures.
  if (completeTable && teamList.every((team) => table.get(team.teamId)?.playedGames === team.currentPlayed)) {
    for (const team of teamList) {
      const row = table.get(team.teamId)!;
      team.currentPoints = row.points;
      team.currentGF = row.goalsFor;
      team.currentGA = row.goalsAgainst;
    }
  }
  const currentRank = new Map(
    [...teamList]
      .sort(
        (a, b) =>
          b.currentPoints - a.currentPoints ||
          b.currentGF - b.currentGA - (a.currentGF - a.currentGA) ||
          b.currentGF - a.currentGF ||
          a.name.localeCompare(b.name),
      )
      .map((team, index) => [team.teamId, index + 1]),
  );
  const positionTotals = new Map(teamList.map(({ teamId }) => [teamId, 0]));
  const titleCounts = new Map(teamList.map(({ teamId }) => [teamId, 0]));
  const topFourCounts = new Map(teamList.map(({ teamId }) => [teamId, 0]));
  const relegationCounts = new Map(teamList.map(({ teamId }) => [teamId, 0]));
  const pointsTotals = new Map(teamList.map(({ teamId }) => [teamId, 0]));

  for (let simulation = 0; simulation < SIMULATIONS; simulation++) {
    const points = new Map(
      teamList.map(({ teamId, currentPoints }) => [teamId, currentPoints]),
    );
    const goalsFor = new Map(
      teamList.map(({ teamId, currentGF }) => [teamId, currentGF]),
    );
    const goalsAgainst = new Map(
      teamList.map(({ teamId, currentGA }) => [teamId, currentGA]),
    );

    for (const match of remaining) {
      const home = stats.get(match.homeTeam.id);
      const away = stats.get(match.awayTeam.id);
      if (!home || !away) continue;
      const homeGoals = poissonSample(match.expected.home);
      const awayGoals = poissonSample(match.expected.away);
      goalsFor.set(home.teamId, (goalsFor.get(home.teamId) ?? 0) + homeGoals);
      goalsAgainst.set(
        home.teamId,
        (goalsAgainst.get(home.teamId) ?? 0) + awayGoals,
      );
      goalsFor.set(away.teamId, (goalsFor.get(away.teamId) ?? 0) + awayGoals);
      goalsAgainst.set(
        away.teamId,
        (goalsAgainst.get(away.teamId) ?? 0) + homeGoals,
      );

      if (homeGoals > awayGoals)
        points.set(home.teamId, (points.get(home.teamId) ?? 0) + 3);
      else if (homeGoals < awayGoals)
        points.set(away.teamId, (points.get(away.teamId) ?? 0) + 3);
      else {
        points.set(home.teamId, (points.get(home.teamId) ?? 0) + 1);
        points.set(away.teamId, (points.get(away.teamId) ?? 0) + 1);
      }
    }

    const ranking = teamList
      .map(({ teamId }) => teamId)
      .sort(
        (a, b) =>
          (points.get(b) ?? 0) - (points.get(a) ?? 0) ||
          (goalsFor.get(b) ?? 0) -
            (goalsAgainst.get(b) ?? 0) -
            ((goalsFor.get(a) ?? 0) - (goalsAgainst.get(a) ?? 0)) ||
          (goalsFor.get(b) ?? 0) - (goalsFor.get(a) ?? 0),
      );

    ranking.forEach((teamId, index) => {
      positionTotals.set(teamId, (positionTotals.get(teamId) ?? 0) + index + 1);
    });
    titleCounts.set(ranking[0], (titleCounts.get(ranking[0]) ?? 0) + 1);
    for (const teamId of ranking.slice(0, TOP_FOUR_PLACES)) {
      topFourCounts.set(teamId, (topFourCounts.get(teamId) ?? 0) + 1);
    }
    for (const teamId of ranking.slice(-RELEGATION_PLACES)) {
      relegationCounts.set(teamId, (relegationCounts.get(teamId) ?? 0) + 1);
    }
    for (const [teamId, finalPoints] of points) {
      pointsTotals.set(teamId, (pointsTotals.get(teamId) ?? 0) + finalPoints);
    }
  }

  const teams = teamList
    .map((team) => {
      const row = completeTable ? table.get(team.teamId) : undefined;
      return {
        teamId: team.teamId,
        name: team.name,
        shortName: team.shortName,
        crest: team.crest,
        currentPosition: row?.position ?? currentRank.get(team.teamId) ?? teamList.length,
        currentPoints: row?.points ?? team.currentPoints,
        currentPlayed: row?.playedGames ?? team.currentPlayed,
        currentGD: row?.goalDifference ?? team.currentGF - team.currentGA,
        predictedPosition: Math.round(((positionTotals.get(team.teamId) ?? 0) / SIMULATIONS) * 10) / 10,
        avgPoints: Math.round(((pointsTotals.get(team.teamId) ?? 0) / SIMULATIONS) * 10) / 10,
        titleProb: Math.round(((titleCounts.get(team.teamId) ?? 0) / SIMULATIONS) * 1000) / 10,
        topFourProb: Math.round(((topFourCounts.get(team.teamId) ?? 0) / SIMULATIONS) * 1000) / 10,
        relegationProb: Math.round(((relegationCounts.get(team.teamId) ?? 0) / SIMULATIONS) * 1000) / 10,
      };
    })
    .sort((a, b) => a.currentPosition - b.currentPosition);

  return {
    data: {
      competition: competition.name,
      season,
      source:
        "OpenFootball 2018/19–2025/26 and Football-data.org current-season fixtures and results",
      simulations: SIMULATIONS,
      matchesPlayed: completed.length,
      matchesRemaining: remaining.length,
      leagueAvgHomeGoals: Math.round(leagueAvgHome * 100) / 100,
      leagueAvgAwayGoals: Math.round(leagueAvgAway * 100) / 100,
      formHalfLifeDays: FORM_HALF_LIFE_DAYS,
      strengthPriorMatches: PRIOR_MATCHES,
      teams,
    },
    cache: "standard" as const,
  };
}
