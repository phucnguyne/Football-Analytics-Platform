import type { Prisma } from "@app/database";
import { z } from 'zod'
import { footballDataReferee } from '@app/database/src/football-data-payload'

const snapshotPlayer = z.object({ id: z.number().int().positive(), name: z.string().min(1).max(200),
  position: z.string().max(40).nullish(), shirtNumber: z.number().int().min(0).max(999).nullish() })
const snapshotEvent = z.object({ minute: z.number().int().min(0).max(150), injuryTime: z.number().int().min(0).max(60).nullish(),
  team: z.object({ id: z.number().int().positive(), name: z.string().max(200).optional() }),
  type: z.string().max(40).nullish(), card: z.string().max(40).nullish(),
  player: snapshotPlayer.nullish(), playerIn: snapshotPlayer.nullish(), playerOut: snapshotPlayer.nullish(),
  scorer: snapshotPlayer.nullish(), assist: snapshotPlayer.nullish(),
  x: z.number().min(0).max(100).nullish(), y: z.number().min(0).max(100).nullish(), xG: z.number().min(0).max(1).nullish(),
})

function publicRows<T>(value: unknown, schema: z.ZodType<T>, limit: number): T[] {
  if (!Array.isArray(value) || value.length > limit) return []
  return value.flatMap(row => {
    const result = schema.safeParse(row)
    return result.success ? [result.data] : []
  })
}

// Deliberately minimal response shape: API routes can use Prisma `select` rather
// than materialising every database column solely to serialize a match response.
type TeamResponseFields = {
  id: number;
  name: string;
  shortName: string;
  crest: string | null;
  founded: number | null;
  venue: string | null;
};

type MatchWithIncludes = {
  id: number;
  utcDate: Date;
  status: string;
  minute: number | null;
  matchday: number | null;
  stage: string | null;
  lastUpdated: Date | null;
  leagueId: number;
  seasonId: number | null;
  homeTeamId: number;
  awayTeamId: number;
  homeTeam: TeamResponseFields;
  awayTeam: TeamResponseFields;
  score: {
    winner: string | null;
    duration: string | null;
    homeTeamGoals: number;
    awayTeamGoals: number;
    homeTeamGoalsHT: number | null;
    awayTeamGoalsHT: number | null;
    scoreExtraTimeHome: number | null;
    scoreExtraTimeAway: number | null;
    scorePenaltyHome: number | null;
    scorePenaltyAway: number | null;
  } | null;
  league: { id: number; name: string; emblem: string | null };
  winProbHome: number | null;
  winProbDraw: number | null;
  winProbAway: number | null;
  winProbKey: string | null;
};

type MatchWithDetails = MatchWithIncludes & {
  rawData: Prisma.JsonValue | null;
  events: Array<{
    type: string;
    minute: number;
    minuteExtra: number | null;
    team: string;
    xG: number | null;
    analyticsSource?: "REAL" | "GENERATED" | null;
    x: number | null;
    y: number | null;
    player: { id: number; name: string } | null;
    relatedPlayer: { id: number; name: string } | null;
  }>;
  lineups: Array<{
    teamId: number;
    playerId: number;
    isStarter: boolean;
    position: string | null;
    shirtNumber: number | null;
    player: { id: number; name: string };
  }>;
};

type MatchEventWithCoordinates = MatchWithDetails["events"][number];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function storedPrediction(m: MatchWithIncludes) {
  if (m.winProbHome == null || (m.status !== "SCHEDULED" && m.status !== "TIMED")) return null;

  if (m.league.name !== "Premier League") return null;

  // Older Premier League list data can contain decimal probabilities.
  const factor = m.winProbHome <= 1 ? 100 : 1;
  return {
    homeWin: Math.round(m.winProbHome * factor * 10) / 10,
    draw: Math.round((m.winProbDraw ?? 0) * factor * 10) / 10,
    awayWin: Math.round((m.winProbAway ?? 0) * factor * 10) / 10,
  };
}

/** Convert a Prisma Team row to football-data.org API shape */
export function toTeamResponse(t: TeamResponseFields) {
  return {
    id: t.id,
    name: t.name,
    shortName: t.shortName,
    tla: t.shortName,
    crest: t.crest,
    founded: t.founded,
    venue: t.venue,
  };
}

/** Convert a Prisma Match (with includes) to football-data.org API shape */
export function toMatchResponse(m: MatchWithIncludes) {
  return {
    id: m.id,
    utcDate: m.utcDate.toISOString(),
    status: m.status,
    minute: m.minute ?? null,
    matchday: m.matchday,
    stage: m.stage,
    lastUpdated: m.lastUpdated?.toISOString() ?? null,
    homeTeam: toTeamResponse(m.homeTeam),
    awayTeam: toTeamResponse(m.awayTeam),
    score: m.score
      ? {
          winner:
            m.score.winner === "HOME"
              ? "HOME_TEAM"
              : m.score.winner === "AWAY"
                ? "AWAY_TEAM"
                : m.score.winner,
          duration:
            m.score.duration === "PENALTY"
              ? "PENALTY_SHOOTOUT"
              : m.score.duration,
          fullTime: {
            home: m.score.homeTeamGoals,
            away: m.score.awayTeamGoals,
          },
          halfTime: {
            home: m.score.homeTeamGoalsHT,
            away: m.score.awayTeamGoalsHT,
          },
          extraTime: {
            home: m.score.scoreExtraTimeHome,
            away: m.score.scoreExtraTimeAway,
          },
          penalties: {
            home: m.score.scorePenaltyHome,
            away: m.score.scorePenaltyAway,
          },
        }
      : {
          winner: null,
          duration: "REGULAR",
          fullTime: { home: null, away: null },
          halfTime: { home: null, away: null },
        },
    competition: {
      id: m.league.id,
      name: m.league.name,
      emblem: m.league.emblem,
    },
    prediction: storedPrediction(m),
  };
}

/** Convert a Prisma Match with full details to the football-data.org single-match shape */
export function toMatchDetailResponse(m: MatchWithDetails) {
  const base = toMatchResponse(m);
  const candidate = isRecord(m.rawData) ? m.rawData : {};
  const rawData = (candidate.id == null || candidate.id === m.id) &&
    (candidate.utcDate == null || (typeof candidate.utcDate === 'string' && Date.parse(candidate.utcDate) === +m.utcDate)) ? candidate : {};
  const providerHomeTeam = isRecord(rawData.homeTeam) && rawData.homeTeam.id === m.homeTeamId ? rawData.homeTeam : {};
  const providerAwayTeam = isRecord(rawData.awayTeam) && rawData.awayTeam.id === m.awayTeamId ? rawData.awayTeam : {};
  const eventsFrom = (value: unknown) => publicRows(value, snapshotEvent, 300)
    .filter(event => event.team.id === m.homeTeamId || event.team.id === m.awayTeamId);
  const prefer = <T, U>(first: T[], fallback: U[]) => first.length ? first : fallback;

  // Build goals from MatchEvents of type GOAL/OWN_GOAL/PENALTY_GOAL
  const storedGoals = m.events
    .filter((e) => ["GOAL", "OWN_GOAL", "PENALTY_GOAL"].includes(e.type))
    .sort((a, b) => a.minute - b.minute)
    .map((event) => {
      const e = event as MatchEventWithCoordinates;
      return {
        minute: e.minute,
        injuryTime: e.minuteExtra ?? null,
        type:
          e.type === "OWN_GOAL"
            ? "OWN"
            : e.type === "PENALTY_GOAL"
              ? "PENALTY"
              : "REGULAR",
        team:
          e.team === "HOME"
            ? { id: m.homeTeam.id, name: m.homeTeam.name }
            : { id: m.awayTeam.id, name: m.awayTeam.name },
        scorer: e.player ? { id: e.player.id, name: e.player.name } : null,
        assist: e.relatedPlayer
          ? { id: e.relatedPlayer.id, name: e.relatedPlayer.name }
          : null,
        xG: e.xG ?? null,
        analyticsSource: e.analyticsSource ?? null,
        x: e.x ?? null,
        y: e.y ?? null,
      };
    });

  const goals = prefer(eventsFrom(rawData.goals), storedGoals);
  // Legacy SHOT rows have no verified provenance; only provider shot data is exposed.
  const shots = eventsFrom(rawData.shots);

  // Build bookings from YELLOW_CARD/SECOND_YELLOW/RED_CARD events
  const storedBookings = m.events
    .filter((e) =>
      ["YELLOW_CARD", "SECOND_YELLOW", "RED_CARD"].includes(e.type),
    )
    .sort((a, b) => a.minute - b.minute)
    .map((e) => ({
      minute: e.minute,
      team:
        e.team === "HOME"
          ? { id: m.homeTeam.id, name: m.homeTeam.name }
          : { id: m.awayTeam.id, name: m.awayTeam.name },
      player: e.player ? { id: e.player.id, name: e.player.name } : null,
      card:
        e.type === "SECOND_YELLOW"
          ? "SECOND_YELLOW"
          : e.type === "RED_CARD"
            ? "RED"
            : "YELLOW_CARD",
    }));

  // Build substitutions from SUBSTITUTION events
  const storedSubstitutions = m.events
    .filter((e) => e.type === "SUBSTITUTION")
    .sort((a, b) => a.minute - b.minute)
    .map((e) => ({
      minute: e.minute,
      team:
        e.team === "HOME"
          ? { id: m.homeTeam.id, name: m.homeTeam.name }
          : { id: m.awayTeam.id, name: m.awayTeam.name },
      playerOut: e.player ? { id: e.player.id, name: e.player.name } : null,
      playerIn: e.relatedPlayer
        ? { id: e.relatedPlayer.id, name: e.relatedPlayer.name }
        : null,
    }));

  const bookings = prefer(eventsFrom(rawData.bookings), storedBookings);
  const substitutions = prefer(eventsFrom(rawData.substitutions), storedSubstitutions);

  // Build lineups
  const homeLineup = m.lineups
    .filter((l) => l.teamId === m.homeTeamId)
    .map((l) => ({
      id: l.player.id,
      name: l.player.name,
      position: l.position,
      shirtNumber: l.shirtNumber,
    }));

  const awayLineup = m.lineups
    .filter((l) => l.teamId === m.awayTeamId)
    .map((l) => ({
      id: l.player.id,
      name: l.player.name,
      position: l.position,
      shirtNumber: l.shirtNumber,
    }));

  return {
    ...base,
    goals,
    shots,
    bookings,
    substitutions,
    venue: typeof rawData.venue === "string" && rawData.venue.length <= 250 ? rawData.venue : null,
    homeTeam: {
      ...base.homeTeam,
      formation: typeof providerHomeTeam.formation === 'string' && /^\d(?:-\d){2,4}$/.test(providerHomeTeam.formation) ? providerHomeTeam.formation : null,
      lineup:
        prefer(publicRows(providerHomeTeam.lineup, snapshotPlayer, 30), homeLineup.filter(
          (l) => m.lineups.find((ml) => ml.playerId === l.id)?.isStarter,
        )),
      bench:
        prefer(publicRows(providerHomeTeam.bench, snapshotPlayer, 30), homeLineup.filter(
          (l) => !m.lineups.find((ml) => ml.playerId === l.id)?.isStarter,
        )),
    },
    awayTeam: {
      ...base.awayTeam,
      formation: typeof providerAwayTeam.formation === 'string' && /^\d(?:-\d){2,4}$/.test(providerAwayTeam.formation) ? providerAwayTeam.formation : null,
      lineup:
        prefer(publicRows(providerAwayTeam.lineup, snapshotPlayer, 30), awayLineup.filter(
          (l) => m.lineups.find((ml) => ml.playerId === l.id)?.isStarter,
        )),
      bench:
        prefer(publicRows(providerAwayTeam.bench, snapshotPlayer, 30), awayLineup.filter(
          (l) => !m.lineups.find((ml) => ml.playerId === l.id)?.isStarter,
        )),
    },
    referees: publicRows(rawData.referees, footballDataReferee, 20),
  };
}
