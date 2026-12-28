'use client'

import { useQuery } from '@tanstack/react-query'

interface TeamPrediction {
  teamId: number;
  name: string;
  shortName: string;
  crest: string | null;
  currentPosition: number;
  predictedPosition: number;
  currentPoints: number;
  currentPlayed: number;
  currentGD: number;
  avgPoints: number;
  titleProb: number;
  topFourProb: number;
  relegationProb: number;
}

interface SeasonPrediction {
  competition: string;
  season: number;
  source: string;
  simulations: number;
  matchesPlayed: number;
  matchesRemaining: number;
  leagueAvgHomeGoals: number;
  leagueAvgAwayGoals: number;
  formHalfLifeDays: number;
  strengthPriorMatches: number;
  teams: TeamPrediction[];
}

async function fetchSeasonPrediction(): Promise<SeasonPrediction> {
  const res = await fetch("/api/predictions/season");
  if (!res.ok) {
    // Propagate the error body so the UI can show a specific message
    const body = await res.json().catch(() => ({}));
    const err = new Error(
      body?.error ?? "Failed to fetch predictions",
    ) as Error & { status: number };
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export function useSeasonForecast(userId?: string) {
  return useQuery({
    queryKey: ['season-prediction', userId],
    enabled: !!userId,
    queryFn: fetchSeasonPrediction,
    staleTime: 60_000,
    refetchInterval: 60_000,
    retry: false,
  })
}
