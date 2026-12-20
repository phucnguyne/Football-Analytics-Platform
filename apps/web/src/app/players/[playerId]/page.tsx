"use client";

import { useTranslations } from "next-intl";
import { DataSourceLabel } from "@/components/ui/DataSourceLabel";
import { dataSourceFor } from "@/lib/data-source";
import { isGoalkeeper, playerMetricValue, playerRadarMetrics } from "@/lib/player-metrics";
import { PlayerSeasonOverview, type OptaSeason } from "@/components/players/PlayerSeasonOverview";
import { use } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Container } from "@/components/ui/grid";
import { ChartSkeleton, PageSkeleton } from "@/components/ui/Skeleton";
import { ErrorMessage } from "@/components/ui/ErrorMessage";
import { PlayerHeatmapCard } from "@/components/players/PlayerHeatmapCard";
import { SimilarPlayersCard } from "@/components/players/SimilarPlayersCard";
import { PlayerCareerTimeline } from "@/components/players/PlayerCareerTimeline";
import { PlayerPhoto } from "@/components/players/PlayerPhoto";
import { TeamCrest } from "@/components/teams/TeamCrest";

const PlayerRadarChart = dynamic(
  () =>
    import("@/components/players/PlayerRadarChart").then((module) => ({
      default: module.PlayerRadarChart,
    })),
  { loading: () => <ChartSkeleton />, ssr: false },
);

const PlayerFormTrend = dynamic(
  () =>
    import("@/components/players/PlayerFormTrend").then((module) => ({
      default: module.PlayerFormTrend,
    })),
  { loading: () => <ChartSkeleton className="h-[480px]" />, ssr: false },
);

const PlayerComparisonDashboard = dynamic(
  () =>
    import("@/components/players/PlayerComparisonDashboard").then((module) => ({
      default: module.PlayerComparisonDashboard,
    })),
  { loading: () => <ChartSkeleton className="h-[640px]" />, ssr: false },
);

async function getPlayer(id: string) {
  const res = await fetch(`/api/persons/${id}`);
  if (!res.ok) throw new Error("Failed to fetch player");
  return res.json();
}

export default function PlayerDetailsPage({
  params,
}: {
  params: Promise<{ playerId: string }>;
}) {
  const t = useTranslations('Player')
  const metric = useTranslations("Export");
  const playerMetric = useTranslations('PlayerMetrics');
  const common = useTranslations("Common");
  const { playerId } = use(params);

  const {
    data: player,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["player", playerId],
    queryFn: () => getPlayer(playerId),
    enabled: !!playerId,
    refetchOnWindowFocus: true,
    placeholderData: undefined,
  });

  if (isLoading) return <PageSkeleton variant="detail" />;
  if (isError || !player) return <ErrorMessage />;

  const stats = player.stats;
  const goalkeeper = isGoalkeeper(player.position);
  const savedOpta: OptaSeason | undefined = player.optaSeason ?? undefined;
  const opta = savedOpta && savedOpta.season >= (player.statsSeason ?? 0) ? savedOpta : undefined;
  const optaRadar = playerRadarMetrics(goalkeeper).filter(key => playerMetricValue(opta?.radar, key) !== null).length >= 3
    ? opta?.radar : undefined;
  const summary = opta ? { ...opta.metrics, matchesPlayed: opta.matchesPlayed, minutesPlayed: opta.minutesPlayed } : stats;
  const summarySeason = opta?.season ?? player.statsSeason;
  const summaryTeam = opta?.team ?? player.statsTeam;
  const statsProvider = player.statsSource === 'soccer-data' ? 'Soccer Data' : player.statsSource === 'highlightly' ? 'Highlightly'
    : player.statsSource === 'api-football' ? 'API-Football' : undefined;
  const currentTeam = 'currentTeam' in player ? player.currentTeam : player.teams?.[0];

  if (player.lineupMatchId) {
    return (
      <Container className="space-y-5 py-10">
        <Link href={`/matches/${player.lineupMatchId}#match-lineups`}
          className="inline-flex rounded-sm text-sm font-semibold text-primary underline-offset-4 hover:underline">
          ← {t('backToLineup')}
        </Link>
        <section className="max-w-xl space-y-4 rounded-2xl border bg-card p-6">
          <div className="flex items-center gap-3">
            <h1 className="broadcast-title">{player.name}</h1>
            {player.shirtNumber != null && <span className="rounded-md bg-muted px-2 py-1 text-sm">#{player.shirtNumber}</span>}
          </div>
          {player.position && <p className="text-sm text-muted-foreground">{player.position}</p>}
          {currentTeam && (
            <Link href={`/teams/${currentTeam.id}`} className="flex w-fit items-center gap-2 font-medium hover:text-primary">
              <TeamCrest team={currentTeam} size={24} />
              {currentTeam.name}
            </Link>
          )}
          <p className="text-sm text-muted-foreground">{t('lineupProfile')}</p>
        </section>
      </Container>
    );
  }

  return (
    <Container className="py-10">
      <Link
        href="/teams"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary transition-colors mb-6"
      >
        ← {common("backToTeams")}
      </Link>

      <div className="grid lg:grid-cols-3 gap-8">
        {/* Left Col: Player Profile Card */}
        <div className="space-y-6">
          <div className="broadcast-panel relative flex flex-col items-center overflow-hidden p-6 text-center">
            <div className="field-lines pointer-events-none absolute inset-x-0 top-0 h-24 [mask-image:linear-gradient(black,transparent)]" aria-hidden="true" />

            <PlayerPhoto
              playerId={player.id}
              name={player.name}
              photo={player.photo}
              className="relative z-10 mb-4 h-24 w-24 rounded-full border-4 border-background shadow-md"
            />

            <h1 className="broadcast-title mb-1">
              {player.name}
            </h1>
            {player.identitySource === 'pitch-api' && <DataSourceLabel kind="real" detail="PitchAPI" />}
            <div className="flex items-center gap-2 text-muted-foreground text-sm font-medium mb-4 uppercase tracking-wider">
              {player.position?.replace("_", " ")}
            </div>

            {currentTeam && (
              <Link
                href={`/teams/${currentTeam.id}`}
                className="flex items-center gap-2 hover:bg-muted/50 p-2 rounded-lg transition-colors border"
              >
                {currentTeam.crest && (
                  <Image
                    src={currentTeam.crest}
                    alt={currentTeam.name}
                    width={24}
                    height={24}
                  />
                )}
                <span className="font-semibold text-sm">
                  {currentTeam.name}
                </span>
                {player.shirtNumber && (
                  <span className="text-muted-foreground border-l pl-2 text-xs">
                    #{player.shirtNumber}
                  </span>
                )}
              </Link>
            )}

            <div className="w-full grid grid-cols-2 gap-4 mt-6 text-sm">
              <div className="bg-muted/30 p-3 rounded-xl border border-transparent">
                <p className="text-muted-foreground text-xs uppercase mb-1">
                  {t('nationality')}
                </p>
                <p className="font-semibold">
                  {player.nationality || t('unknown')}
                </p>
              </div>
              <div className="bg-muted/30 p-3 rounded-xl border border-transparent">
                <p className="text-muted-foreground text-xs uppercase mb-1">
                  {t('age')}
                </p>
                <p className="font-semibold">
                  {player.dateOfBirth
                    ? `${new Date().getFullYear() - new Date(player.dateOfBirth).getFullYear()} yrs`
                    : t('unknown')}
                </p>
              </div>
            </div>
          </div>

          {/* Basic Stats Summary */}
          {summary ? (
            <div className="bg-card p-6 rounded-2xl border">
              <h3 className="text-lg font-bold mb-2">{t('seasonSummary')}{summarySeason ? ` · ${summarySeason}/${String(summarySeason + 1).slice(-2)}` : ''}</h3>
              <DataSourceLabel kind={opta ? 'real' : dataSourceFor([stats.dataSource])} detail={opta ? 'Opta' : statsProvider} className="mb-4" />
              {(summaryTeam || player.statsCoverage === 'matches') && (
                <p className="mb-3 text-sm text-muted-foreground">
                  {[summaryTeam, (opta || player.statsCoverage === 'matches') && t('mapCoverage', { count: summary.matchesPlayed })].filter(Boolean).join(' · ')}
                </p>
              )}
              <div className="grid grid-cols-2 gap-4">
                <div className="text-center p-4 bg-muted/20 rounded-xl">
                  <p className="text-3xl font-black tabular-nums text-primary mb-1">
                    {summary.matchesPlayed ?? '—'}
                  </p>
                  <p className="text-[10px] uppercase text-muted-foreground font-bold tracking-widest">
                    {metric('matches')}
                  </p>
                </div>
                <div className="text-center p-4 bg-muted/20 rounded-xl">
                  <p className="text-3xl font-black tabular-nums text-primary mb-1">
                    {(goalkeeper ? summary.saves : summary.goals) ?? '—'}
                  </p>
                  <p className="text-[10px] uppercase text-muted-foreground font-bold tracking-widest">
                    {goalkeeper ? playerMetric('saves') : metric('goals')}
                  </p>
                </div>
                <div className="text-center p-4 bg-muted/20 rounded-xl">
                  <p className="text-3xl font-black tabular-nums text-primary mb-1">
                    {(goalkeeper ? summary.goalsConceded : summary.assists) ?? '—'}
                  </p>
                  <p className="text-[10px] uppercase text-muted-foreground font-bold tracking-widest">
                    {goalkeeper ? playerMetric('goalsConceded') : metric('assists')}
                  </p>
                </div>
                <div className="text-center p-4 bg-muted/20 rounded-xl">
                  <p className="text-3xl font-black tabular-nums text-primary mb-1">
                    {summary.minutesPlayed == null ? '—' : `${summary.minutesPlayed}′`}
                  </p>
                  <p className="text-[10px] uppercase text-muted-foreground font-bold tracking-widest">
                    {metric('minutes')}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-2 rounded-2xl border bg-card p-6">
              <h3 className="text-lg font-bold">{t('seasonSummary')}</h3>
              <DataSourceLabel kind="unavailable" />
            </div>
          )}
        </div>

        {/* Right Col: Advanced Stats Radar & Details */}
        <div className="lg:col-span-2 space-y-6">
          <PlayerSeasonOverview
            playerId={player.id}
            name={player.name}
            goalkeeper={goalkeeper}
            opta={opta}
            stats={stats}
            provider={statsProvider}
            statsSeason={player.statsSeason}
            statsCoverage={player.statsCoverage}
          />

          <PlayerRadarChart
            playerStats={optaRadar ?? stats}
            positionalAverages={optaRadar ? null : player.positionalAverages}
            playerName={player.name}
            position={player.position?.replace("_", " ") || t('unknown')}
            provider={optaRadar ? 'Opta' : statsProvider}
            season={optaRadar ? opta?.season : player.statsSeason}
          />

          <PlayerFormTrend playerId={player.id} />

          <PlayerCareerTimeline playerId={player.id} playerName={player.name} />

          <PlayerHeatmapCard player={player} />

          <SimilarPlayersCard
            playerId={player.id}
            playerTeamId={player.statsTeamId ?? currentTeam?.id ?? player.currentTeam?.id}
          />
        </div>
      </div>

      {/* Head-to-Head Comparison Tool Section */}
      <div id="compare" className="mt-12">
        <PlayerComparisonDashboard initialPlayer1Id={player.id} />
      </div>
    </Container>
  );
}
