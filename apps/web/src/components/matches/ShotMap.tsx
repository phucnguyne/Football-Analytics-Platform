"use client";

import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { DataSourceLabel } from '@/components/ui/DataSourceLabel'
import React, { memo, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { FootballDataMatchEvent, MatchStatistics } from "@/types/football-data";

interface ShotPoint {
  teamId: number | null;
  x: number;
  y: number;
  xG: number | null;
  providerXg?: number | null;
  outcome: string | null;
  player: string | null;
  playerId: number | null;
  minute: number;
  technique?: string;
  bodyPart?: string;
  isGoal: boolean;
}

interface ShotMapApiResponse {
  available: boolean;
  pendingFinal?: boolean;
  shots: ShotPoint[];
  source: string;
  matchId: number;
  season?: number | null;
  xgModel?: { name: string; source: string } | null;
  form?: { homeMatches: number; awayMatches: number } | null;
  ownGoalsExcluded?: { home: number; away: number };
  pitchApiShotTotals?: { home: number; away: number };
}

interface ShotMapProps {
  matchId: string | number;
  homeTeam: { id: number; name: string; shortName?: string };
  awayTeam: { id: number; name: string; shortName?: string };
  /** Legacy prop — ignored when StatsBomb data is available */
  events?: FootballDataMatchEvent[];
  teamShots?: MatchStatistics['shots'];
  alternativeShotTotals?: { source: string; home: number; away: number };
  playing?: boolean;
  recentlyFinished?: boolean;
}

export const ShotMap = memo(function ShotMap({
  matchId,
  homeTeam,
  awayTeam,
  events = [],
  teamShots,
  alternativeShotTotals,
  playing = false,
  recentlyFinished = false,
}: ShotMapProps) {
  const t = useTranslations('Match')
  const { data: sbData, isPending, isError } = useQuery<ShotMapApiResponse>({
    queryKey: ["match-shots", matchId],
    queryFn: async ({ signal }) => {
      const res = await fetch(`/api/matches/${matchId}/shots`, { signal });
      if (!res.ok) throw new Error("Failed to fetch shot data");
      return res.json();
    },
    staleTime: recentlyFinished ? 30_000 : 30 * 60 * 1000,
    refetchInterval: ({ state }) => recentlyFinished && (!state.data?.available || state.data.pendingFinal) ? 30_000 : false,
    retry: false,
  });

  // Fallback: map legacy events prop to ShotPoint shape
  const fallbackShots = useMemo(
    () =>
      events
        .filter(
          (e) =>
            e.analyticsSource === "REAL" &&
            (e.type === "SHOT" ||
              e.type === "GOAL" ||
              e.type === "PENALTY_GOAL" ||
              e.eventType === "goal") &&
            Number.isFinite(e.x) &&
            Number.isFinite(e.y),
        )
        .map((event) => {
          const x = event.x ?? 0
          const y = event.y ?? 0
          const scale = x <= 1 && y <= 1 ? 100 : 1
          const isGoal = event.type === "GOAL" || event.type === "PENALTY_GOAL" || event.eventType === "goal"
          const playerId = event.scorer?.id ?? event.player?.id
          return {
            x: x * scale, y: y * scale, xG: null, isGoal,
            teamId: event.team?.id ?? null,
            outcome: isGoal ? "Goal" : null,
            player: event.scorer?.name ?? event.player?.name ?? null,
            playerId: typeof playerId === 'number' ? playerId : null,
            minute: event.minute ?? 0,
          }
        }),
    [events],
  );

  const shots: ShotPoint[] = sbData?.available ? sbData.shots : fallbackShots;
  if (!shots.length) return isPending ? null : (
    <section className="rounded-2xl border bg-card p-5">
      <h3 className="text-lg font-bold">{t('shotMap')}</h3>
      <p role={isError ? 'status' : undefined} className="mt-1 text-sm text-muted-foreground">
        {t(isError ? 'shotMapLoadFailed' : playing || recentlyFinished ? 'shotMapPending' : 'unavailableShots')}
      </p>
    </section>
  );

  const homeShots = shots.filter(({ teamId }) => teamId === homeTeam.id);
  const awayShots = shots.filter(({ teamId }) => teamId === awayTeam.id);
  const statsHome = teamShots?.home
  const statsAway = teamShots?.away
  const shotTotalsDiffer = sbData?.available && statsHome != null && statsAway != null &&
    (statsHome !== homeShots.length || statsAway !== awayShots.length)
  const provider = sbData?.source === 'soccer-data-shots' ? 'Soccer Data'
    : sbData?.source === 'statsbomb-open-data' ? 'StatsBomb' : sbData?.source === 'understat-shots' ? 'Understat'
    : sbData?.source === 'pitch-api-shots' ? 'PitchAPI' : undefined
  const primaryXg = (shot: ShotPoint) => sbData?.xgModel ? shot.xG : shot.providerXg ?? null
  const hasXg = shots.some(shot => primaryXg(shot) !== null)

  const total = (points: ShotPoint[]) => {
    const values = points.map(primaryXg)
    return values.length && values.every(value => value !== null)
      ? values.reduce((sum, value) => sum + value, 0).toFixed(2) : '—'
  }
  const totalXg = { home: total(homeShots), away: total(awayShots) }
  const goalsCount = { home: homeShots.filter((shot) => shot.isGoal).length, away: awayShots.filter((shot) => shot.isGoal).length }

  return (
    <div className="bg-card rounded-2xl border p-6 space-y-4">
      <div className="flex items-center justify-between border-b pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-6 bg-primary rounded-full" />
            <h3 className="text-lg font-bold">{t('shotMap')}</h3>
            <DataSourceLabel
              kind="real"
              detail={provider === 'StatsBomb' ? 'StatsBomb Open Data' : provider}
            />
            {provider === 'Understat' && (
              <a href="https://github.com/oladeeayo/pl-catalogue" className="text-xs underline text-muted-foreground">pl-catalogue</a>
            )}
          </div>
          {sbData?.xgModel && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <DataSourceLabel kind="model" detail={sbData.xgModel.name} />
              <a href={sbData.xgModel.source} className="inline-flex items-center rounded bg-white px-2 py-1" rel="noreferrer">
                <Image src="/statsbomb-attribution.png" alt="StatsBomb Open Data" width={88} height={14} className="h-auto w-[88px]" />
              </a>
            </div>
          )}
          {sbData?.form && (
            <p className="mt-2 text-xs text-muted-foreground">
              {t('xgFormCoverage', { home: sbData.form.homeMatches, away: sbData.form.awayMatches })}
            </p>
          )}
          <p className="text-xs text-muted-foreground mt-0.5">
            {sbData?.season ? `${sbData.season}/${String(sbData.season + 1).slice(-2)} · ` : ''}
            {t('recordedShotCount', { count: shots.length })}
          </p>
          {sbData?.ownGoalsExcluded && <p className="mt-1 text-xs text-muted-foreground">{t('shotOwnGoalsExcluded', { count: sbData.ownGoalsExcluded.home + sbData.ownGoalsExcluded.away })}</p>}
        </div>

        {/* xG Summary */}
        <div className="flex gap-6 text-center text-sm">
          <div>
            <div className="text-xs text-muted-foreground">
              {homeTeam.shortName || homeTeam.name}
            </div>
            <div className="font-bold text-blue-400">{totalXg.home} xG</div>
            <div className="text-xs text-muted-foreground">
              {goalsCount.home}G
            </div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">
              {awayTeam.shortName || awayTeam.name}
            </div>
            <div className="font-bold text-red-400">{totalXg.away} xG</div>
            <div className="text-xs text-muted-foreground">
              {goalsCount.away}G
            </div>
          </div>
        </div>
      </div>

      {shotTotalsDiffer && <p className="text-xs text-muted-foreground">
        {t('shotTotalsDiffer', { statsHome, statsAway,
          mapHome: homeShots.length, mapAway: awayShots.length })}
      </p>}
      {sbData?.pitchApiShotTotals && <p className="text-xs text-muted-foreground">
        {t('pitchApiShotTotals', { home: sbData.pitchApiShotTotals.home, away: sbData.pitchApiShotTotals.away })}
      </p>}
      {alternativeShotTotals && <p className="text-xs text-muted-foreground">
        {t('alternativeShotTotals', { source: alternativeShotTotals.source === 'highlightly' ? 'Highlightly' : alternativeShotTotals.source, home: alternativeShotTotals.home, away: alternativeShotTotals.away })}
      </p>}

      {/* Team labels */}
      <div className="flex justify-between text-sm font-semibold">
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-full bg-blue-500" />
          <span>{homeTeam.shortName || homeTeam.name}</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-full bg-red-500" />
          <span>{awayTeam.shortName || awayTeam.name}</span>
        </div>
      </div>

      {/* Pitch */}
      <div className="relative w-full aspect-[2/1] bg-green-700/90 rounded-lg overflow-hidden border-2 border-white/80 shadow-inner">
        {/* Pitch Markings */}
        <div className="absolute top-0 bottom-0 left-1/2 w-0 border-l-2 border-white/60" />
        <div className="absolute top-1/2 left-1/2 w-[20%] aspect-square -translate-x-1/2 -translate-y-1/2 border-2 border-white/60 rounded-full" />
        <div className="absolute top-1/2 left-1/2 w-2 h-2 -translate-x-1/2 -translate-y-1/2 bg-white/60 rounded-full" />
        {/* Penalty Areas */}
        <div className="absolute top-[20%] bottom-[20%] left-0 w-[16%] border-2 border-white/60 border-l-0" />
        <div className="absolute top-[20%] bottom-[20%] right-0 w-[16%] border-2 border-white/60 border-r-0" />
        {/* 6 Yard Boxes */}
        <div className="absolute top-[35%] bottom-[35%] left-0 w-[5%] border-2 border-white/60 border-l-0" />
        <div className="absolute top-[35%] bottom-[35%] right-0 w-[5%] border-2 border-white/60 border-r-0" />
        {/* Penalty Spots */}
        <div className="absolute top-1/2 left-[11%] w-1.5 h-1.5 -translate-y-1/2 bg-white/60 rounded-full" />
        <div className="absolute top-1/2 right-[11%] w-1.5 h-1.5 -translate-y-1/2 bg-white/60 rounded-full" />

        {/* Render shots — StatsBomb coords: x=0–100% left=home attack right */}
        {shots.map((shot, i) => {
          // StatsBomb: x along pitch (0=home goal, 100=away goal), y = width
          // We show home shots attacking right (high x), away attacking left
          const isHome = shot.teamId === homeTeam.id;
          const isAway = shot.teamId === awayTeam.id;
          // Normalize x to [0,1], flipping for away team
          const nx = shot.x / 100;
          const ny = shot.y / 100;
          const displayX = isAway ? 1 - nx : nx;
          const displayY = isAway ? 1 - ny : ny;
          const size = Math.max(7, Math.min(28, (primaryXg(shot) ?? 0) * 40 + 7));

          return (
            <div
              key={i}
              title={[
                `${shot.minute}'`, shot.player, shot.outcome,
                shot.xG != null ? `xG ${shot.xG.toFixed(3)}` : null,
                shot.providerXg != null ? `${provider ? provider + ' ' : ''}xG ${shot.providerXg.toFixed(3)}` : null,
                shot.technique,
              ].filter(Boolean).join(' · ')}
              className={`absolute rounded-full transform -translate-x-1/2 -translate-y-1/2 transition-transform hover:scale-150 cursor-crosshair
                ${isHome ? "bg-blue-500" : isAway ? "bg-red-500" : "bg-neutral-400"}
                ${shot.isGoal ? "border-[3px] border-white z-10 shadow-lg" : "opacity-70 border border-black/20"}
              `}
              style={{
                left: `${displayX * 100}%`,
                top: `${displayY * 100}%`,
                width: `${size}px`,
                height: `${size}px`,
              }}
            />
          );
        })}
      </div>

      {/* Legend */}
      <div className="text-xs text-muted-foreground flex gap-6 justify-center flex-wrap">
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-full bg-neutral-400 opacity-70 border border-black/20" />
          <span>{t('shot')}</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-full bg-neutral-400 border-[3px] border-white ring-1 ring-black/20" />
          <span>{t('goal')}</span>
        </div>
        {hasXg && <div className="flex items-center gap-4">
          <div className="w-1.5 h-1.5 rounded-full bg-neutral-400" />
          <div className="w-3 h-3 rounded-full bg-neutral-400" />
          <div className="w-5 h-5 rounded-full bg-neutral-400" />
          <span className="ml-1">{t('sizeXg')}</span>
        </div>}
      </div>
    </div>
  );
});
