"use client";

import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { useLiveStore } from "@/store/useLiveStore";

export function useMatchLive(enabled = true, matchId?: number) {
  const liveMatches = useLiveStore((state) => matchId === undefined ? state.liveMatches : undefined);
  const liveMatch = useLiveStore(useShallow((state) => matchId === undefined ? undefined : state.liveMatches[matchId]));
  const isConnected = useLiveStore((state) => state.isConnected);
  const isInitializing = useLiveStore((state) => state.isInitializing);
  const hasSnapshot = useLiveStore((state) => state.hasSnapshot);
  const refreshFailed = useLiveStore((state) => state.refreshFailed);
  const checkedAt = useLiveStore((state) => matchId === undefined ? state.checkedAt : null);
  const refresh = useLiveStore((state) => state.refresh);
  const connect = useLiveStore((state) => state.connect);
  const disconnect = useLiveStore((state) => state.disconnect);

  useEffect(() => {
    if (!enabled) return;
    void connect(matchId);
    return () => {
      disconnect(matchId);
    };
  }, [connect, disconnect, enabled, matchId]);

  return {
    liveMatch,
    liveMatchesArray: liveMatches ? Object.values(liveMatches) : [],
    isConnected,
    isInitializing,
    hasSnapshot,
    refreshFailed,
    checkedAt,
    refresh,
  };
}
