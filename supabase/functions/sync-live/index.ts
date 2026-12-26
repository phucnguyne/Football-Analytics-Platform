import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const footballDataApiKey = Deno.env.get("FOOTBALL_DATA_API_KEY");
const footballDataApiUrl =
  Deno.env.get("FOOTBALL_DATA_API_URL") ?? "https://api.football-data.org/v4";
const syncSecret = Deno.env.get("SYNC_FUNCTION_SECRET");
const pushDispatchUrl = Deno.env.get("PUSH_DISPATCH_URL");
const pushDispatchSecret = Deno.env.get("PUSH_DISPATCH_SECRET");

async function dispatchMatchPush() {
  if (!pushDispatchUrl || !pushDispatchSecret) return;
  try {
    const response = await fetch(pushDispatchUrl, {
      method: "POST",
      redirect: "error",
      headers: { "x-push-secret": pushDispatchSecret },
      signal: AbortSignal.timeout(50_000),
    });
    if (!response.ok) console.error("Match push dispatch failed", response.status);
  } catch {
    console.error("Match push dispatch did not complete");
  }
}

if (!supabaseUrl || !serviceRoleKey || !footballDataApiKey || !syncSecret) {
  throw new Error("Missing required Supabase live-sync function secrets");
}

const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const statusMap: Record<string, string> = {
  SCHEDULED: "SCHEDULED",
  TIMED: "TIMED",
  IN_PLAY: "IN_PLAY",
  PAUSED: "PAUSED",
  FINISHED: "FINISHED",
  POSTPONED: "POSTPONED",
  CANCELLED: "CANCELLED",
  SUSPENDED: "SUSPENDED",
};

const winnerMap: Record<string, string> = {
  HOME_TEAM: "HOME",
  AWAY_TEAM: "AWAY",
  DRAW: "DRAW",
};

const durationMap: Record<string, string> = {
  REGULAR: "REGULAR",
  EXTRA_TIME: "EXTRA_TIME",
  PENALTY_SHOOTOUT: "PENALTY",
};

type Candidate = { id: number; status: string; utcDate: string; lastUpdated: string | null };
const minuteMs = 60_000;
const batchSize = 25;

async function upcomingAndLiveIds(now: Date, reconcile: boolean): Promise<number[]> {
  const nowMs = now.getTime()
  const hoursBack = reconcile ? 14 * 24 : 48
  const { data, error } = await admin.from("matches")
    .select("id,status,utcDate,lastUpdated")
    .in("status", ["SCHEDULED", "TIMED", "IN_PLAY", "PAUSED", "SUSPENDED", "POSTPONED", "FINISHED"])
    .gte("utcDate", new Date(nowMs - hoursBack * 60 * minuteMs).toISOString())
    .lte("utcDate", new Date(nowMs + 3 * minuteMs).toISOString())
  if (error) throw error

  return ((data ?? []) as Candidate[]).flatMap((match) => {
    if (match.status === "FINISHED") {
      const recentlyChanged = match.lastUpdated && Date.parse(match.lastUpdated) >= nowMs - 12 * minuteMs
      return recentlyChanged || (reconcile && Date.parse(match.utcDate) >= nowMs - 48 * 60 * minuteMs)
        ? [match.id] : []
    }
    if (match.status === "POSTPONED" && !reconcile) return []
    return [match.id]
  })
}

type ProviderMatch = {
  id: number;
  status: string;
  minute?: number | null;
  lastUpdated?: string;
  utcDate?: string;
  score?: {
    fullTime?: { home?: number | null; away?: number | null };
    halfTime?: { home?: number | null; away?: number | null };
    winner?: string | null;
    duration?: string | null;
  };
};

Deno.serve(async (request) => {
  if (request.method !== "POST") {
    return Response.json({ error: "method not allowed" }, { status: 405 });
  }
  if (request.headers.get("x-sync-secret") !== syncSecret) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const reconcile = new URL(request.url).searchParams.get("reconcile") === "1";
    const ids = await upcomingAndLiveIds(now, reconcile);
    const fixtures: { fixture: ProviderMatch; fetchedAt: string }[] = [];
    for (let offset = 0; offset < ids.length; offset += batchSize) {
      const batch = ids.slice(offset, offset + batchSize);
      const url = new URL(`${footballDataApiUrl.replace(/\/$/, "")}/matches`);
      url.searchParams.set("ids", batch.join(","));
      const response = await fetch(url, {
        headers: { "X-Auth-Token": footballDataApiKey },
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`football-data.org returned ${response.status}`);
      const payload: { matches?: ProviderMatch[] } = await response.json();
      const requested = new Set(batch);
      const fetchedAt = new Date().toISOString();
      if (!Array.isArray(payload.matches)) throw new Error("Missing provider match list");
      fixtures.push(...payload.matches.filter((match) => requested.has(match.id))
        .map((fixture) => ({ fixture, fetchedAt })));
    }
    const updates = fixtures.flatMap(({ fixture, fetchedAt }) => {
      const status = statusMap[fixture.status];
      if (!Number.isSafeInteger(fixture.id) || fixture.id <= 0 || !status) return [];
      const updated = Date.parse(fixture.lastUpdated ?? "");
      const kickoff = Date.parse(fixture.utcDate ?? "");
      if (!Number.isFinite(updated)) return [];
      return [{
        match_id: fixture.id,
        provider_updated_at: new Date(updated).toISOString(),
        fetched_at: fetchedAt,
        kickoff_at: Number.isFinite(kickoff) ? new Date(kickoff).toISOString() : null,
        status,
        minute: fixture.minute ?? null,
        score_id: crypto.randomUUID(),
        home_goals: fixture.score?.fullTime?.home ?? null,
        away_goals: fixture.score?.fullTime?.away ?? null,
        home_half: fixture.score?.halfTime?.home ?? null,
        away_half: fixture.score?.halfTime?.away ?? null,
        winner: winnerMap[fixture.score?.winner ?? ""] ?? null,
        duration: durationMap[fixture.score?.duration ?? ""] ?? null,
      }];
    });
    const complete = new Set(updates.map(({ match_id }) => match_id)).size === ids.length;
    const result = await admin.rpc("apply_live_match_updates", {
      updates,
      // Reconciliation has its own schedule. It cannot mask a stalled minute job.
      provider_poll_at: complete && !reconcile ? now.toISOString() : null,
    });
    if (result.error) throw result.error;

    return Response.json({ ok: true, ...result.data, date: today, providerRequests: Math.ceil(ids.length / batchSize) });
  } catch {
    console.error(JSON.stringify({
      event: "live_sync_failed", status: 500, requestId: crypto.randomUUID(), timestamp: new Date().toISOString(),
    }));
    return Response.json(
      { error: "sync failed" },
      { status: 500 },
    );
  } finally {
    await dispatchMatchPush();
  }
});
