import "dotenv/config";
import { randomUUID } from "node:crypto";
import { deliverMatchPush } from "../src/push-delivery";
import { env, getFootballDataEnv } from "@app/config";
import {
  PrismaClient,
  MatchStatus,
  Winner,
  Duration,
  EventType,
  Side,
} from "@prisma/client";

const prisma = new PrismaClient({
  datasources: {
    db: { url: env.DATABASE_URL },
  },
});

const { FOOTBALL_DATA_API_KEY: API_KEY, FOOTBALL_DATA_API_URL: API_URL } =
  getFootballDataEnv();

const headers = { "X-Auth-Token": API_KEY };
const watch = process.argv.includes("--watch");
const scoresOnly = process.argv.includes("--scores-only");
const syncInterval = 60_000;
const catchUpInterval = 15 * syncInterval;
let lastCatchUp = 0;

const realtimeUrl = process.env.REALTIME_INTERNAL_URL?.replace(/\/$/, "");
const internalServiceSecret = process.env.INTERNAL_SERVICE_SECRET;

if (
  env.NODE_ENV === "production" &&
  (!realtimeUrl || !internalServiceSecret || internalServiceSecret.length < 32)
) {
  throw new Error(
    "REALTIME_INTERNAL_URL and an INTERNAL_SERVICE_SECRET of at least 32 characters are required for the live-sync worker",
  );
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function todayISO(): string {
  return new Date().toISOString().split("T")[0];
}

const STATUS_MAP: Record<string, MatchStatus> = {
  SCHEDULED: "SCHEDULED",
  TIMED: "TIMED",
  IN_PLAY: "IN_PLAY",
  PAUSED: "PAUSED",
  FINISHED: "FINISHED",
  POSTPONED: "POSTPONED",
  CANCELLED: "CANCELLED",
  SUSPENDED: "SUSPENDED",
};

type ProviderFixture = {
  lastUpdated?: string;
  utcDate?: string;
  fetchedAt?: string;
  id: number;
  status: string;
  minute?: number | null;
  score?: {
    fullTime?: { home?: number | null; away?: number | null };
    halfTime?: { home?: number | null; away?: number | null };
    winner?: string | null;
    duration?: string | null;
  };
};

function mapWinner(w: string | null): Winner | null {
  if (w === "HOME_TEAM") return "HOME";
  if (w === "AWAY_TEAM") return "AWAY";
  if (w === "DRAW") return "DRAW";
  return null;
}

function mapDuration(d: string | null): Duration | null {
  if (d === "REGULAR") return "REGULAR";
  if (d === "EXTRA_TIME") return "EXTRA_TIME";
  if (d === "PENALTY_SHOOTOUT") return "PENALTY";
  return null;
}

function mapGoalType(t: string | null): EventType {
  if (t === "OWN") return "OWN_GOAL";
  if (t === "PENALTY") return "PENALTY_GOAL";
  return "GOAL";
}

function mapCardType(c: string | null): EventType {
  if (c === "RED" || c === "RED_CARD") return "RED_CARD";
  if (c === "SECOND_YELLOW") return "SECOND_YELLOW";
  return "YELLOW_CARD";
}

function toRealtimeStatus(
  status: MatchStatus,
): "SCHEDULED" | "LIVE" | "HT" | "FT" {
  if (status === "IN_PLAY") return "LIVE";
  if (status === "PAUSED") return "HT";
  if (status === "FINISHED") return "FT";
  return "SCHEDULED";
}

async function notifyRealtime(data: {
  matchId: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number;
  awayScore: number;
  minute: number;
  status: "SCHEDULED" | "LIVE" | "HT" | "FT";
}) {
  if (!realtimeUrl || !internalServiceSecret) return;

  try {
    const response = await fetch(`${realtimeUrl}/internal/emit`, {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        "x-internal-secret": internalServiceSecret,
      },
      body: JSON.stringify({ event: "score:updated", data }),
      signal: AbortSignal.timeout(3_000),
    });

    if (!response.ok) {
      console.warn(
        `  Realtime notification failed: ${response.status} ${response.statusText}`,
      );
    }
  } catch (error) {
    // The database remains the source of truth; the next worker cycle retries the cache/broadcast.
    console.warn("  Could not notify realtime service:", error);
  }
}

async function fetchMatchDetails(matchId: number) {
  console.log(`  Fetching details for match ${matchId}...`);
  const res = await fetch(`${API_URL}/matches/${matchId}`, { headers, redirect: "error", signal: AbortSignal.timeout(10_000) });
  if (!res.ok) {
    console.warn(`  Failed to fetch match ${matchId}: ${res.statusText}`);
    return null;
  }
  return res.json();
}

async function saveMatchEvents(matchId: number, homeTeamId: number, data: any) {
  const events: {
    matchId: number;
    type: EventType;
    minute: number;
    minuteExtra: number | null;
    team: Side;
    playerId: number | null;
    relatedPlayerId: number | null;
    detail: string | null;
  }[] = [];

  // Goals
  if (data.goals) {
    for (const g of data.goals) {
      const side: Side = g.team?.id === homeTeamId ? "HOME" : "AWAY";
      events.push({
        matchId,
        type: mapGoalType(g.type),
        minute: g.minute ?? 0,
        minuteExtra: g.injuryTime ?? null,
        team: side,
        playerId: g.scorer?.id ?? null,
        relatedPlayerId: g.assist?.id ?? null,
        detail: g.scorer?.name ?? null,
      });
    }
  }

  // Bookings
  if (data.bookings) {
    for (const b of data.bookings) {
      const side: Side = b.team?.id === homeTeamId ? "HOME" : "AWAY";
      events.push({
        matchId,
        type: mapCardType(b.card),
        minute: b.minute ?? 0,
        minuteExtra: null,
        team: side,
        playerId: b.player?.id ?? null,
        relatedPlayerId: null,
        detail: b.player?.name ?? null,
      });
    }
  }

  // Substitutions
  if (data.substitutions) {
    for (const s of data.substitutions) {
      const side: Side = s.team?.id === homeTeamId ? "HOME" : "AWAY";
      events.push({
        matchId,
        type: "SUBSTITUTION",
        minute: s.minute ?? 0,
        minuteExtra: null,
        team: side,
        playerId: s.playerOut?.id ?? null,
        relatedPlayerId: s.playerIn?.id ?? null,
        detail: `${s.playerOut?.name ?? "?"} → ${s.playerIn?.name ?? "?"}`,
      });
    }
  }

  if (events.length > 0) {
    const providerIds = [...new Set(events.flatMap(event => [event.playerId, event.relatedPlayerId]
      .filter((id): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0)))];
    const players = providerIds.length ? await prisma.player.findMany({
      where: { OR: [{ id: { in: providerIds } }, { footballDataId: { in: providerIds } }] },
      select: { id: true, footballDataId: true },
    }) : [];
    const localIds = new Map(players.flatMap(player => [[player.id, player.id] as const,
      ...(player.footballDataId == null ? [] : [[player.footballDataId, player.id] as const])]));
    for (const event of events) {
      event.playerId = event.playerId == null ? null : localIds.get(event.playerId) ?? null;
      event.relatedPlayerId = event.relatedPlayerId == null ? null : localIds.get(event.relatedPlayerId) ?? null;
    }
    await prisma.matchEvent.deleteMany({ where: { matchId } });
    await prisma.matchEvent.createMany({ data: events });
    console.log(`  Saved ${events.length} events for match ${matchId}`);
  }
}

async function syncLiveMatches() {
  const startTime = Date.now();
  const today = todayISO();
  const syncLog = await prisma.$transaction(async (tx) => {
    // Starting two local web servers should not double the upstream requests.
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(1725305)`;
    const active = await tx.syncLog.findFirst({
      where: {
        entity: "live-matches",
        OR: [
          { status: "RUNNING", startTime: { gte: new Date(startTime - 2 * syncInterval) } },
          ...(watch ? [{ startTime: { gt: new Date(startTime - syncInterval) } }] : []),
        ],
      },
      select: { id: true },
    });
    if (active) return null;
    return tx.syncLog.create({
      data: { entity: "live-matches", status: "RUNNING", message: `Syncing matches for ${today}` },
    });
  });
  if (!syncLog) return;
  console.log(`\n[${new Date(startTime).toISOString()}] Starting live sync for ${today}...`);

  try {
    // The status-only feed can miss an in-play result for a known fixture.
    const scheduled = await prisma.match.findMany({
      where: {
        utcDate: { lte: new Date(startTime + 180_000) },
        OR: [
          { status: { in: ["IN_PLAY", "PAUSED"] } },
          {
            utcDate: { gte: new Date(startTime - 36 * 3_600_000) },
            status: { in: ["TIMED", "SCHEDULED", "SUSPENDED", "FINISHED"] },
          },
        ],
      },
      select: { id: true, status: true, utcDate: true, lastUpdated: true },
      orderBy: { utcDate: "asc" },
    });
    const catchUp = startTime - lastCatchUp >= catchUpInterval;
    const ids = scheduled.filter((match) => {
      if (match.status === "FINISHED") return (match.lastUpdated?.getTime() ?? 0) >= startTime - 300_000;
      if (match.status === "IN_PLAY" || match.status === "PAUSED") return true;
      return catchUp || startTime - match.utcDate.getTime() <= 4 * 3_600_000;
    }).map(({ id }) => id);
    const apiMatches: ProviderFixture[] = [];
    for (let offset = 0; offset < ids.length; offset += 25) {
      const batch = ids.slice(offset, offset + 25);
      const url = new URL(`${API_URL.replace(/\/$/, "")}/matches`);
      url.searchParams.set("ids", batch.join(","));
      const res = await fetch(url, { headers, redirect: "error", signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`API returned ${res.status}: ${res.statusText}`);
      const data: { matches?: ProviderFixture[] } = await res.json();
      const requested = new Set(batch);
      const fetchedAt = new Date().toISOString();
      apiMatches.push(...(data.matches ?? []).filter((match) => requested.has(match.id))
        .map((match) => ({ ...match, fetchedAt })));
    }
    console.log(`Received ${apiMatches.length} of ${ids.length} requested fixtures`);

    let processed = 0;
    let detailsFetched = 0;

    const accepted = apiMatches.filter((match) => Number.isFinite(Date.parse(match.lastUpdated ?? "")));
    for (const m of accepted) {
      // Check if this match exists in our DB
      const existing = await prisma.match.findUnique({
        where: { id: m.id },
        include: {
          events: { take: 1 },
          score: true,
          homeTeam: true,
          awayTeam: true,
        },
      });

      if (!existing) {
        console.log(`  Match ${m.id} not in DB, skipping`);
        continue;
      }

      const status = STATUS_MAP[m.status];
      if (!status) continue;
      const homeScore = m.score?.fullTime?.home ?? existing.score?.homeTeamGoals;
      const awayScore = m.score?.fullTime?.away ?? existing.score?.awayTeamGoals;
      const minute = m.minute ?? 0;
      const scoreChanged =
        existing.score?.homeTeamGoals !== homeScore ||
        existing.score?.awayTeamGoals !== awayScore;
      const statusChanged =
        existing.status !== status || existing.minute !== (m.minute ?? null);

      const update = {
        match_id: m.id, provider_updated_at: m.lastUpdated, fetched_at: m.fetchedAt,
        kickoff_at: Number.isFinite(Date.parse(m.utcDate ?? "")) ? m.utcDate : null,
        status, minute: m.minute ?? null, score_id: randomUUID(),
        home_goals: m.score?.fullTime?.home ?? null, away_goals: m.score?.fullTime?.away ?? null,
        home_half: m.score?.halfTime?.home ?? null, away_half: m.score?.halfTime?.away ?? null,
        winner: mapWinner(m.score?.winner ?? null), duration: m.score?.duration ? mapDuration(m.score.duration) : null,
      };
      const [applied] = await prisma.$queryRaw<{ result: { changed: number; accepted: number } }[]>`
        SELECT public.apply_live_match_updates(${JSON.stringify([update])}::jsonb) AS result
      `;
      if (!applied.result.accepted) continue;

      // Keep Redis and Socket.IO in sync after the DB transaction has committed.
      // Republish active matches so a restarted realtime service can fill its cache.
      if (
        !scoresOnly && homeScore != null && awayScore != null
        && (scoreChanged || statusChanged || status === "IN_PLAY" || status === "PAUSED")
      ) {
        await notifyRealtime({
          matchId: String(m.id),
          homeTeam: existing.homeTeam.name,
          awayTeam: existing.awayTeam.name,
          homeScore,
          awayScore,
          minute,
          status: toRealtimeStatus(status),
        });
      }

      // If FINISHED and no events saved yet, fetch details
      if (!scoresOnly && status === "FINISHED" && existing.events.length === 0) {
        // Rate limit: wait 1.5s between detail fetches (10 req/min limit)
        await sleep(1500);
        const detail = await fetchMatchDetails(m.id);
        if (detail) {
          await saveMatchEvents(m.id, existing.homeTeamId, detail);
          // Save raw data
          await prisma.$executeRaw`
            UPDATE matches
            SET "rawData" = (CASE WHEN jsonb_typeof("rawData") = 'object' THEN "rawData" ELSE '{}'::jsonb END)
              || ${JSON.stringify(detail)}::jsonb
            WHERE id = ${m.id}::integer
          `;
          detailsFetched++;
        }
      }

      processed++;
    }

    if (new Set(accepted.map(({ id }) => id)).size === ids.length) {
      await prisma.$queryRaw`SELECT public.apply_live_match_updates('[]'::jsonb, ${new Date(startTime)}::timestamptz)`;
    }
    const durationMs = Date.now() - startTime;

    // Update sync log
    await prisma.syncLog.update({
      where: { id: syncLog.id },
      data: {
        status: "SUCCESS",
        itemCount: processed,
        endTime: new Date(),
        durationMs,
        message: `Synced ${processed} matches, fetched ${detailsFetched} details`,
      },
    });

    if (catchUp) lastCatchUp = startTime;
    console.log(
      `\nSync complete! ${processed} matches processed, ${detailsFetched} details fetched (${durationMs}ms)`,
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.error("Sync failed:", msg);

    await prisma.syncLog.update({
      where: { id: syncLog.id },
      data: {
        status: "FAILED",
        endTime: new Date(),
        durationMs: Date.now() - startTime,
        message: msg,
      },
    });
    if (!watch) process.exitCode = 1;
  }
}

async function run() {
  do {
    try {
      await syncLiveMatches();
      if (!scoresOnly) await deliverMatchPush(prisma);
    } catch (error) {
      console.error("Live worker cycle failed:", error);
      if (!watch) process.exitCode = 1;
    }
    if (watch) await sleep(syncInterval);
  } while (watch);
}

run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
