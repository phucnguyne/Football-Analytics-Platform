"use client";

import { Suspense, use, useEffect } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import Image from "next/image";
import stadium from "@/assets/brand/broadcast-stadium.webp";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Container } from "@/components/ui/grid";
import { getMatch } from "@/lib/api";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { ErrorMessage } from "@/components/ui/ErrorMessage";
import { StatusBadge } from "@/components/ui/Badge";
import { useMatchLive } from "@/hooks/useMatchLive";
import { LiveStatsBars } from "@/components/matches/LiveStatsBars";
import { MatchEvents, MatchForm, MatchLineups } from "@/components/matches/MatchDetailsPanels";
import { TeamCrest } from "@/components/teams/TeamCrest";
import { MatchComments } from "@/components/matches/MatchComments";
import { MatchInsight } from "@/components/matches/MatchInsight";
import { SharedPrediction } from "@/components/matches/SharePrediction";
import { MatchPredictionForm } from "@/components/dashboard/MatchPredictionForm";
import { StadiumPhoto } from "@/components/teams/StadiumPhoto";
import { getClubBrand } from "@/lib/club-stadiums";
import { AlgorithmicPrediction } from "@/components/matches/AlgorithmicPrediction";
import { TacticalInsights, type TacticalData } from "@/components/tactics/TacticalInsights";
import { applyLiveSubstitutions, matchEvents } from "@/lib/match-detail";
import { isPlaceholderPlayerName } from "@/lib/data-source";
import { hasMatchStats } from "@app/database/src/match-coverage";
import type { FootballDataBenchPlayer, FootballDataLineupPlayer, FootballDataMatchDetail, FootballDataMatchEvent, MatchStatistics } from "@/types/football-data";

const MomentumGraph = dynamic(() => import("@/components/matches/MomentumGraph").then((module) => module.MomentumGraph), { ssr: false });
const ShotMap = dynamic(() => import("@/components/matches/ShotMap").then((module) => module.ShotMap), { ssr: false });

type MatchStats = MatchStatistics & {
  available: boolean;
  source?: string;
  cardSource?: string;
  shotSource?: string;
  shotsOnTargetSource?: string;
  shotSourceUrl?: string;
  alternativeShotTotals?: { source: string; home: number; away: number };
  momentum?: { minute: number; value: number }[];
};
type SupplementalDetails = {
  events: FootballDataMatchEvent[];
  lineups?: { teamId: number; formation?: string; players: FootballDataLineupPlayer[]; bench?: FootballDataBenchPlayer[] }[];
  eventSource?: string;
  timelinePending?: boolean;
  lineupSource?: string;
};

function isLive(status: string | undefined) {
  return status === "IN_PLAY" || status === "PAUSED";
}

function isScheduled(status: string | undefined) {
  return status === "SCHEDULED" || status === "TIMED";
}

async function matchSection<T>(id: string, section: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(`/api/matches/${id}/${section}`, { signal });
  if (!response.ok) throw new Error(`Match ${section} request failed`);
  return response.json();
}

export default function MatchDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: routeId } = use(params);
  const t = useTranslations("Match");
  const teamText = useTranslations("Team");
  const format = useFormatter();
  const now = useNow({ updateInterval: 30_000 }).getTime();
  const queryClient = useQueryClient();
  const { data: match, isLoading, isError } = useQuery({
    queryKey: ["match", routeId],
    queryFn: () => getMatch(routeId),
    staleTime: 30_000,
    refetchInterval: ({ state }) => {
      if (isLive(state.data?.status)) return 60_000;
      if (!state.data || !isScheduled(state.data.status)) return false;
      const elapsed = Date.now() - new Date(state.data.utcDate).getTime();
      return elapsed >= 0 && elapsed < 4 * 60 * 60_000 ? 60_000 : false;
    },
  });

  const id = match?.id && match.id > 0 ? String(match.id) : routeId;
  const positiveId = Number(id) > 0;
  const kickoff = match ? new Date(match.utcDate).getTime() : Infinity;
  const monitorLive = positiveId && (isLive(match?.status) || (isScheduled(match?.status) && now >= kickoff - 15 * 60_000 && now < kickoff + 4 * 60 * 60_000));
  const { liveMatch } = useMatchLive(monitorLive, Number(id));
  const liveUpdate = monitorLive ? liveMatch : undefined;
  const { status: liveStatus, homeGoals: liveHomeGoals, awayGoals: liveAwayGoals } = liveUpdate ?? {};
  const status = liveStatus ?? match?.status;
  const playing = isLive(status);
  const finished = status === "FINISHED";
  const recentlyFinished = finished && now < kickoff + 6 * 60 * 60_000;
  const hasStarted = playing || finished || status === "SUSPENDED" || status === "AWARDED";
  const beforeKickoff = isScheduled(status) && now < kickoff;
  const loadSupplements = positiveId && (hasStarted || (beforeKickoff && now >= kickoff - 45 * 60_000));
  const { data: supplements, isFetching: loadingSupplements } = useQuery({
    queryKey: ["provider-events", id],
    queryFn: ({ signal }) => matchSection<SupplementalDetails>(id, "provider-events", signal),
    enabled: loadSupplements,
    staleTime: 30_000,
    retry: false,
    refetchInterval: ({ state }) => playing || (recentlyFinished && (state.data?.timelinePending || !state.data?.events?.length))
      ? 30_000 : loadSupplements && beforeKickoff ? 5 * 60_000 : false,
  });
  const { data: stats, isFetching: loadingStats, isError: statsFailed } = useQuery({
    queryKey: ["match-stats", id],
    queryFn: ({ signal }) => matchSection<MatchStats>(id, "stats", signal),
    enabled: positiveId && hasStarted,
    staleTime: 30_000,
    retry: false,
    refetchInterval: ({ state }) => playing || (recentlyFinished && !state.data?.available) ? 30_000 : false,
  });
  const { data: tactics, isFetching: loadingTactics } = useQuery({
    queryKey: ["tactics", id],
    queryFn: ({ signal }) => matchSection<TacticalData>(id, "tactics", signal),
    enabled: positiveId && finished,
    staleTime: 60_000,
    retry: false,
  });

  useEffect(() => {
    if (!liveStatus) return;
    void queryClient.invalidateQueries({ queryKey: ["match", routeId] });
    void queryClient.invalidateQueries({ queryKey: ["provider-events", id] });
    void queryClient.invalidateQueries({ queryKey: ["match-stats", id] });
    if (liveStatus === "FINISHED") {
      void queryClient.invalidateQueries({ queryKey: ["tactics", id] });
      void queryClient.invalidateQueries({ queryKey: ["match-shots", id] });
    }
  }, [id, routeId, liveStatus, liveHomeGoals, liveAwayGoals, queryClient]);

  if (isLoading) return <PageSkeleton variant="detail" />;
  if (!match) return <ErrorMessage />;

  const teams = [match.homeTeam, match.awayTeam];
  const homeGoals = liveHomeGoals ?? match.score?.fullTime?.home ?? null;
  const awayGoals = liveAwayGoals ?? match.score?.fullTime?.away ?? null;
  const hasScore = homeGoals !== null && awayGoals !== null;
  const halfTime = match.score?.halfTime;
  const currentMinute = liveUpdate?.minute ?? match.minute;
  const events = matchEvents(match, supplements?.events ?? []);
  const timeline = events.filter((event) => ['goal', 'booking', 'sub'].includes(event.eventType ?? ''));
  const scorers = timeline.filter((event) => event.eventType === "goal" && event.scorer?.name);
  const lineups = teams.map((team) => {
    const official = team.lineup?.filter((player) => player.name && !isPlaceholderPlayerName(player.name));
    const saved = tactics?.teams.find((entry) => entry.id === team.id);
    const provider = supplements?.lineups?.find((entry) => entry.teamId === team.id);
    const lineup = official?.length ? official : provider?.players ?? saved?.lineup.filter((player) => player.isStarter);
    const savedFormation = typeof saved?.formation === 'number' ? String(saved.formation).split("").join("-") : saved?.formation ?? undefined;
    const formation = team.formation ?? provider?.formation ?? savedFormation;
    const officialBench = team.bench?.filter((player) => player.name && !isPlaceholderPlayerName(player.name));
    const bench = officialBench?.length ? officialBench : provider?.bench ?? saved?.lineup.filter((player) => !player.isStarter);
    const squad = { ...team, lineup, formation, bench };
    return playing ? applyLiveSubstitutions(squad, events) : squad;
  }).filter((team) => team.lineup?.length);
  const form = [
    { team: match.homeTeam, results: match.recentForm?.home ?? [] },
    { team: match.awayTeam, results: match.recentForm?.away ?? [] },
  ];
  const hasForm = form.some(({ results }) => results.length > 0);
  const matchStatistics = stats?.available ? stats : match.statistics;
  const hasStatistics = hasMatchStats(matchStatistics);
  const sections = [
    { id: "match-statistics", label: t("statistics"), available: hasStatistics },
    { id: "match-events", label: t("events"), available: timeline.length > 0 },
    { id: "match-tactics", label: t("tactics"), available: !!tactics?.available },
    { id: "match-lineups", label: t("lineup"), available: lineups.length > 0 },
    { id: "match-form", label: t("formGuide"), available: hasForm },
  ].filter(({ available }) => available);
  const referee = match.referees?.find((person) => person.type === "REFEREE");
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const homeStadium = getClubBrand(String(match.homeTeam.id), match.homeTeam.name)?.stadium;
  const showStadium = homeStadium && (match.venue
    ? match.venue.trim().toLowerCase() === homeStadium.name.toLowerCase()
    : match.competition?.code !== "WC");

  return (
    <>
      <section data-no-reveal className="relative isolate overflow-hidden border-b bg-card">
      {!showStadium && <Image src={stadium} alt="" fill sizes="100vw" className="-z-20 object-cover object-[center_62%] opacity-30" />}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(115deg,color-mix(in_srgb,var(--color-secondary)_22%,var(--color-background)),transparent_65%),linear-gradient(0deg,var(--color-background),transparent_85%)]" />
      <Container className="py-5 sm:py-8">
      <Link href="/matches" className="mb-4 inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground transition-colors hover:text-primary sm:mb-6">
        <span aria-hidden="true">←</span> {t("back")}
      </Link>

        <h1 className="sr-only">{match.homeTeam.name} {t("versus")} {match.awayTeam.name}</h1>
        <div className="text-center">
          {match.competition?.name && <p className="broadcast-label text-primary">{match.competition.name}</p>}
          <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-muted-foreground sm:text-sm">
            {status && <StatusBadge status={status} />}
            {playing && currentMinute != null && <span className="font-bold text-primary">{currentMinute}&apos;</span>}
            {match.matchday != null && <span>{t("matchday", { day: match.matchday })}</span>}
            <time dateTime={match.utcDate}>
              {format.dateTime(new Date(match.utcDate), { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "numeric", timeZone })}
            </time>
          </div>
        </div>
        <div className="mx-auto mt-6 grid max-w-5xl grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-center sm:mt-8 sm:gap-5">
          {teams.map((team, index) => (
            <Link key={team.id} href={`/teams/${team.id}`}
              className={`row-start-1 flex min-w-0 flex-col items-center gap-2 text-sm font-black uppercase italic transition-colors hover:text-primary sm:gap-3 lg:px-1 lg:text-2xl ${index === 0 ? "col-start-1 lg:flex-row-reverse" : "col-start-3 lg:flex-row"}`}>
              <TeamCrest team={team} size={72} className="max-h-12 max-w-12 sm:max-h-none sm:max-w-none" />
              <span className="min-w-0 break-words">
                <span className="mb-1 block text-[10px] tracking-wider text-muted-foreground not-italic sm:text-xs">
                  {t(index === 0 ? "homeSide" : "awaySide")}
                </span>
                {team.shortName || team.name}
              </span>
            </Link>
          ))}
          <div className="broadcast-panel col-start-2 row-start-1 min-w-20 rounded-sm bg-card/90 px-2.5 py-3 text-center backdrop-blur md:min-w-42 md:px-5 md:py-4">
            <p className="font-mono text-3xl font-bold whitespace-nowrap tabular-nums tracking-tight sm:text-5xl">
              {hasScore ? `${homeGoals} : ${awayGoals}` : t("versus")}
            </p>
            {halfTime?.home != null && halfTime.away != null && (
              <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
                {t("halfTimeScore", { home: halfTime.home, away: halfTime.away })}
              </p>
            )}
          </div>
        </div>
        {scorers.length > 0 && (
          <div className="mx-auto mt-3 grid max-w-3xl grid-cols-2 gap-4 text-center">
            {teams.map((team) => (
              <ul key={team.id} className="space-y-1 text-xs text-muted-foreground" aria-label={`${t("scorers")} · ${team.name}`}>
                {scorers.filter((event) => event.team?.id === team.id).map((goal, index) => (
                  <li key={index}>
                    {goal.scorer?.name} {goal.minute != null && <span className="tabular-nums">{goal.minute}&apos;{goal.injuryTime ? `+${goal.injuryTime}` : ""}</span>}
                  </li>
                ))}
              </ul>
            ))}
          </div>
        )}
        {(match.venue || referee?.name) && (
          <p className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-1 text-center text-xs text-muted-foreground">
            {match.venue && <span>{match.venue}</span>}
            {referee?.name && <span>{t("referee", { name: referee.name })}</span>}
          </p>
        )}
      </Container>
      </section>

      <Container className="py-6 sm:py-8">
      <Suspense><SharedPrediction /></Suspense>
      {positiveId && <MatchPredictionForm key={id} matchId={Number(id)} open={beforeKickoff} matchStatus={status}
        homeName={match.homeTeam.shortName || match.homeTeam.name} awayName={match.awayTeam.shortName || match.awayTeam.name} />}
      {beforeKickoff && match.prediction && (
        <AlgorithmicPrediction prediction={match.prediction} inputs={match.predictionInputs} homeTeamName={match.homeTeam.shortName || match.homeTeam.name} awayTeamName={match.awayTeam.shortName || match.awayTeam.name} />
      )}
      {showStadium && <StadiumPhoto stadium={homeStadium} label={teamText('homeStadium')} className="mb-6" />}

      {sections.length > 1 && (
        <nav aria-label={t("detailNavigation")} className="sticky top-[var(--site-header-height)] z-20 mb-5 flex gap-2 overflow-x-auto border-b bg-background/95 py-2 backdrop-blur [scrollbar-width:thin]">
          {sections.map((section) => (
            <a key={section.id} href={`#${section.id}`} className="shrink-0 border bg-card px-3 py-2 text-xs font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary sm:text-sm">
              {section.label}
            </a>
          ))}
        </nav>
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]">
        <div className="min-w-0 space-y-5">
          {matchStatistics && (
            <LiveStatsBars stats={matchStatistics} source={stats?.available ? stats.source : match.source} cardSource={stats?.cardSource} shotSource={stats?.shotSource} shotsOnTargetSource={stats?.shotsOnTargetSource} shotSourceUrl={stats?.shotSourceUrl} homeTeam={match.homeTeam} awayTeam={match.awayTeam} />
          )}
          {hasStarted && !hasStatistics && !loadingStats && (
            <p role="status" className="text-sm text-muted-foreground">{t(statsFailed ? "statisticsLoadFailed" : "statisticsUnavailable")}</p>
          )}
          {timeline.length > 0 && <MatchEvents events={timeline} source={supplements?.eventSource} />}
          {hasForm && <MatchForm teams={form} />}
          {stats?.momentum && stats.momentum.length > 0 && (
            <MomentumGraph momentum={stats.momentum} homeTeam={match.homeTeam} awayTeam={match.awayTeam} />
          )}
          {positiveId && hasStarted && <ShotMap matchId={id} homeTeam={match.homeTeam} awayTeam={match.awayTeam} events={events} teamShots={matchStatistics?.shots} alternativeShotTotals={stats?.alternativeShotTotals} playing={playing} recentlyFinished={recentlyFinished} />}
          {tactics?.available && <TacticalInsights data={tactics} />}
          {positiveId && status && <MatchInsight matchId={id} status={status} />}
          {isError && <p role="status" className="text-sm text-muted-foreground">{t("refreshDelayed")}</p>}
          {finished && hasScore && !timeline.length && !lineups.length && !loadingSupplements && !loadingTactics && (
            <p className="text-sm text-muted-foreground">{t("scoreCoverage")}</p>
          )}
          {isScheduled(status) && !beforeKickoff && (
            <p role="status" className="text-sm text-muted-foreground">{t("kickoffStatusPending")}</p>
          )}
        </div>

        <aside className="min-w-0 space-y-5">
          {playing && hasScore && <LiveStandingsImpact match={match} homeGoals={homeGoals} awayGoals={awayGoals} />}
          {positiveId && <MatchComments matchId={id} />}
        </aside>
      </div>
      {lineups.length > 0 && <MatchLineups teams={lineups} source={supplements?.lineupSource} />}
      </Container>
    </>
  );
}

function LiveStandingsImpact({ match, homeGoals, awayGoals }: {
  match: FootballDataMatchDetail;
  homeGoals: number;
  awayGoals: number;
}) {
  const t = useTranslations("Match");
  const homePoints = homeGoals > awayGoals ? 3 : homeGoals === awayGoals ? 1 : 0;
  const awayPoints = awayGoals > homeGoals ? 3 : homeGoals === awayGoals ? 1 : 0;

  return (
    <section className="rounded-2xl border bg-card p-5">
      <h2 className="text-lg font-bold">{t("liveStandings")}</h2>
      <ul className="mt-3 space-y-2">
        {[{ team: match.homeTeam, points: homePoints }, { team: match.awayTeam, points: awayPoints }].map(({ team, points }) => (
          <li key={team.id} className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2 text-sm">
            <span>{team.shortName || team.name}</span>
            <span className="shrink-0 font-bold tabular-nums text-primary">{t("livePoints", { points })}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted-foreground">{t("liveStandingsDescription")}</p>
    </section>
  );
}
