import { logServerError } from '@/lib/server-logger'
import { NextRequest, NextResponse } from "next/server";
import { searchPlayers } from "@/services/player.service";
import { getCompetition } from "@/lib/competition-seasons";
import { playerPositionFilters } from "@/lib/player-position";
import { MAX_SEARCH_LENGTH } from "@/lib/search";

const cacheControl = {
  short: "public, s-maxage=60, stale-while-revalidate=120",
  standard: "public, s-maxage=300, stale-while-revalidate=600",
};

export async function GET(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams;
  const query = searchParams.get("query")?.trim() || "";
  if (query.length > MAX_SEARCH_LENGTH) return NextResponse.json({ error: "invalid search length" }, { status: 400 });
  const teamIdParam = searchParams.get("teamId");
  const parsedLimit = Number.parseInt(searchParams.get("limit") || "25", 10);
  const limit = Number.isInteger(parsedLimit)
    ? Math.min(teamIdParam ? 100 : 50, Math.max(1, parsedLimit))
    : 25;
  const teamId = teamIdParam ? Number.parseInt(teamIdParam, 10) : undefined;
  const positionParam = searchParams.get("position");
  const position = playerPositionFilters.find((group) => group === positionParam);
  if (positionParam !== null && !position) {
    return NextResponse.json({ error: "invalid player position group" }, { status: 400 });
  }

  if (
    teamIdParam &&
    (teamId === undefined || !Number.isInteger(teamId) || teamId <= 0)
  ) {
    return NextResponse.json({ error: "invalid team id" }, { status: 400 });
  }

  try {
    const requested = searchParams.get("competition");
    const competition = getCompetition(requested)?.code;
    if (requested !== null && !competition) return NextResponse.json({ error: "Unsupported competition" }, { status: 404 });
    const result = await searchPlayers({ query, limit, teamId, competition, position });
    return NextResponse.json(result.data, {
      status: result.status,
      headers: result.cache ? { "Cache-Control": cacheControl[result.cache] } : undefined,
    });
  } catch {
    logServerError('player_list_failed', { status: 500 });
    return NextResponse.json({ error: "internal error" }, { status: 500 });
  }
}
