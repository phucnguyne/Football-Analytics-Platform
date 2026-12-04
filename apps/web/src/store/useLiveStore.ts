"use client";

import { create } from "zustand";
import { toast } from "react-hot-toast";
import { supabase } from "@/lib/supabase-browser";
import type { FootballDataMatch } from "@/types/TypesBarrel";

export interface LiveMatchUpdate {
  matchId: number;
  utcDate: string;
  status: string;
  minute: number | null;
  homeTeamId: number;
  homeTeamName: string;
  homeTeamCrest: string | null;
  homeTeamShortName: string;
  awayTeamId: number;
  awayTeamName: string;
  awayTeamCrest: string | null;
  awayTeamShortName: string;
  homeGoals: number | null;
  awayGoals: number | null;
  competition: string;
  matchday: number | null;
}

type LiveFeedStatus = "connecting" | "ready" | "delayed" | "unverified" | "feedError";

interface LiveStoreState {
  liveMatches: Record<number, LiveMatchUpdate>;
  isConnected: boolean;
  status: LiveFeedStatus;
  checkedAt: number | null;
  connect: (matchId?: number) => Promise<void>;
  disconnect: (matchId?: number) => void;
  refresh: () => Promise<void>;
}

const POLL_MS = 5_000;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RECONNECT_DELAY_MS = 30_000;
const REALTIME_REFRESH_DELAY_MS = 1200;
const MAX_SNAPSHOT_AGE_MS = 150_000;

async function fetchLiveMatches(signal: AbortSignal) {
  const response = await fetch("/api/matches?status=IN_PLAY,PAUSED&recentResults=true", { signal });
  if (!response.ok)
    throw new Error(`Failed to load live matches (${response.status})`);

  const data = await response.json() as { matches?: FootballDataMatch[]; providerCheckedAt?: string | null } | null;
  if (!Array.isArray(data?.matches)) throw new Error("Invalid live matches response");
  const matches = data.matches.reduce(
    (matches: Record<number, LiveMatchUpdate>, match) => {
      matches[match.id] = {
        matchId: match.id,
        utcDate: match.utcDate,
        status: match.status,
        minute: match.minute ?? null,
        homeTeamId: match.homeTeam.id,
        homeTeamName: match.homeTeam.name,
        homeTeamCrest: match.homeTeam.crest ?? null,
        homeTeamShortName: match.homeTeam.shortName ?? match.homeTeam.name,
        awayTeamId: match.awayTeam.id,
        awayTeamName: match.awayTeam.name,
        awayTeamCrest: match.awayTeam.crest ?? null,
        awayTeamShortName: match.awayTeam.shortName ?? match.awayTeam.name,
        homeGoals: match.score?.fullTime?.home ?? null,
        awayGoals: match.score?.fullTime?.away ?? null,
        competition: match.competition?.name ?? "",
        matchday: match.matchday ?? null,
      };
      return matches;
    },
    {},
  );
  const time = Date.parse(data.providerCheckedAt ?? '');
  return { matches, checkedAt: Number.isFinite(time) ? time : null };
}

export const useLiveStore = create<LiveStoreState>((set, get) => {
  let consumers = 0;
  let channel: ReturnType<typeof supabase.channel> | undefined;
  let request: AbortController | undefined;
  let refreshQueued = false;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let reconnectAttempts = 0;
  const subscriptions = new Map<number | undefined, number>();

  const canRefresh = () => consumers > 0 && document.visibilityState !== "hidden" && navigator.onLine;

  const markRefreshFailed = () => {
    const { checkedAt, liveMatches } = get();
    set({ status: checkedAt !== null || Object.keys(liveMatches).length ? "delayed" : "feedError" });
  };

  const refresh = async () => {
    if (!canRefresh()) return;
    if (request) {
      refreshQueued = true;
      return;
    }
    const controller = new AbortController();
    request = controller;
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const { matches: nextMatches, checkedAt } = await fetchLiveMatches(controller.signal);
      if (request !== controller || consumers === 0 || !navigator.onLine) return;

      const { liveMatches: previousMatches, checkedAt: previousCheck } = get();
      if (previousCheck !== null && (checkedAt === null || checkedAt < previousCheck)) {
        set({ status: "delayed" });
        return;
      }

      for (const next of Object.values(nextMatches)) {
        const previous = previousMatches[next.matchId];
        if (!previous || next.homeGoals == null || next.awayGoals == null) continue;
        if (previous.status !== "FINISHED" && next.status === "FINISHED") {
          toast(
            `${next.homeTeamName} ${next.homeGoals}-${next.awayGoals} ${next.awayTeamName}\nMatch Finished`,
            { icon: "🏁", duration: 5000, position: "top-right" },
          );
        } else if (
          (next.status === "IN_PLAY" || next.status === "PAUSED") &&
          next.homeGoals + next.awayGoals > (previous.homeGoals ?? 0) + (previous.awayGoals ?? 0)
        ) {
          toast.success(
            `⚽ GOAL! ${next.homeTeamName} ${next.homeGoals}-${next.awayGoals} ${next.awayTeamName}`,
            { duration: 5000, position: "top-right" },
          );
        }
      }
      const status = checkedAt === null
        ? (Object.keys(nextMatches).length ? "delayed" : "unverified")
        : Date.now() - checkedAt > MAX_SNAPSHOT_AGE_MS ? "delayed" : "ready";
      set({ liveMatches: nextMatches, status, checkedAt });
    } catch {
      if (request === controller) markRefreshFailed();
    } finally {
      clearTimeout(timeout);
      if (request === controller) {
        request = undefined;
        if (refreshQueued) {
          refreshQueued = false;
          void refresh();
        }
      }
    }
  };

  const scheduleRefresh = () => {
    if (!canRefresh()) return;
    clearTimeout(refreshTimer);
    // Wait through the shared server snapshot window after the last database change.
    refreshTimer = setTimeout(() => void refresh(), REALTIME_REFRESH_DELAY_MS);
  };

  const subscribe = () => {
    if (!consumers || channel || !navigator.onLine) return;
    const subscription = supabase.channel("live-match-updates").on(
      "postgres_changes",
      { event: "*", schema: "public", table: "live_match_updates" },
      (payload) => {
        const change = payload.eventType === "DELETE" ? payload.old : payload.new;
        const matchId = (change as { match_id?: number }).match_id;
        if (matchId === undefined || subscriptions.has(undefined) || subscriptions.has(matchId)) scheduleRefresh();
      },
    );
    channel = subscription;
    subscription.subscribe((status) => {
      if (channel !== subscription) return;
      if (status === "SUBSCRIBED") {
        reconnectAttempts = 0;
        set({ isConnected: true });
        scheduleRefresh();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        channel = undefined;
        void supabase.removeChannel(subscription);
        set({ isConnected: false });
        const delay = Math.min(1_000 * 2 ** reconnectAttempts, MAX_RECONNECT_DELAY_MS);
        reconnectAttempts += 1;
        reconnectTimer = setTimeout(subscribe, delay);
      }
    });
  };

  const resume = () => {
    if (!canRefresh()) return;
    subscribe();
    void refresh();
  };
  const offline = () => {
    if (!consumers) return;
    const subscription = channel;
    channel = undefined;
    if (subscription) void supabase.removeChannel(subscription);
    clearTimeout(reconnectTimer);
    request?.abort();
    set({ isConnected: false });
    markRefreshFailed();
  };

  return {
    liveMatches: {},
    isConnected: false,
    status: "connecting",
    checkedAt: null,
    refresh,

    connect: async (matchId) => {
      subscriptions.set(matchId, (subscriptions.get(matchId) ?? 0) + 1);
      consumers += 1;
      if (consumers !== 1) return;
      document.addEventListener("visibilitychange", resume);
      window.addEventListener("online", resume);
      window.addEventListener("offline", offline);
      pollTimer = setInterval(() => {
        if (!request) void refresh();
      }, POLL_MS);
      subscribe();
      if (!navigator.onLine) offline();
      await refresh();
    },

    disconnect: (matchId) => {
      const count = subscriptions.get(matchId);
      if (!count) return;
      if (count === 1) subscriptions.delete(matchId);
      else subscriptions.set(matchId, count - 1);
      consumers = Math.max(0, consumers - 1);
      if (consumers) return;

      clearTimeout(refreshTimer);
      clearInterval(pollTimer);
      clearTimeout(reconnectTimer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", offline);
      request?.abort();
      request = undefined;
      refreshQueued = false;

      const subscription = channel;
      channel = undefined;
      if (subscription) void supabase.removeChannel(subscription);
      reconnectAttempts = 0;
      set({
        liveMatches: {}, isConnected: false, status: "connecting", checkedAt: null,
      });
    },
  };
});
