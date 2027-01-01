import { createPrismaClient } from '../src/create-client'

const database = createPrismaClient()

async function audit() {
  const report = await database.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`
    const [schema, players, stats, events, matchStats, history] = await Promise.all([
      tx.$queryRaw`SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'
        AND (table_name, column_name) IN (('player_stats', 'dataSource'), ('match_events', 'analyticsSource'))
        ORDER BY 1, 2`,
      tx.$queryRaw`SELECT COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE name ~* '(Goalkeeper|Defender|Midfielder|Forward) [0-9]+$')::int AS "placeholderNames" FROM public.players`,
      tx.$queryRaw`SELECT COALESCE(to_jsonb(stats)->>'dataSource', 'UNKNOWN') AS source, COUNT(*)::int AS count
        FROM public.player_stats AS stats GROUP BY 1 ORDER BY 1`,
      tx.$queryRaw`SELECT type::text, COALESCE(to_jsonb(event)->>'analyticsSource', 'UNKNOWN') AS source, COUNT(*)::int AS count
        FROM public.match_events AS event
        WHERE type::text = 'SHOT' OR (type::text IN ('GOAL', 'PENALTY_GOAL', 'OWN_GOAL') AND
          (to_jsonb(event)->>'x' IS NOT NULL OR to_jsonb(event)->>'y' IS NOT NULL OR to_jsonb(event)->>'xG' IS NOT NULL))
        GROUP BY 1, 2 ORDER BY 1, 2`,
      tx.$queryRaw`SELECT COUNT(*)::int AS total FROM public.match_statistics`,
      tx.$queryRaw<{ exists: boolean }[]>`SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS exists`,
    ])
    const migrations = history[0]?.exists
      ? await tx.$queryRaw`SELECT migration_name AS name FROM public._prisma_migrations
          WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`
      : null
    const tables = await tx.$queryRaw<{ available: boolean }[]>`SELECT
      to_regclass('public.player_match_stats') IS NOT NULL AND
      to_regclass('public.api_football_player_seasons') IS NOT NULL AND
      to_regclass('public.player_pitch_points') IS NOT NULL AS available`
    const playerCoverage = tables[0]?.available ? {
      fixtures: await tx.$queryRaw`SELECT s."leagueId", s.year, COUNT(m.id)::int AS finished
        FROM public.seasons s LEFT JOIN public.matches m ON m."seasonId" = s.id AND m.status = 'FINISHED'
        WHERE s."isCurrent" OR s.year >= 2024 GROUP BY 1, 2 ORDER BY 2 DESC, 1`,
      appearances: await tx.$queryRaw`SELECT p.source, s.year, COUNT(*)::int AS rows,
        COUNT(DISTINCT p."matchId")::int AS matches, COUNT(DISTINCT p."playerId")::int AS players
        FROM public.player_match_stats p JOIN public.matches m ON m.id = p."matchId"
        LEFT JOIN public.seasons s ON s.id = m."seasonId" GROUP BY 1, 2 ORDER BY 2 DESC, 1`,
      snapshots: await tx.$queryRaw`SELECT s."leagueId", s.year, COUNT(*)::int AS rows
        FROM public.api_football_player_seasons p JOIN public.seasons s ON s.id = p."seasonId"
        GROUP BY 1, 2 ORDER BY 2 DESC, 1`,
      positions: await tx.$queryRaw`SELECT source, season, COUNT(*)::int AS points,
        COUNT(DISTINCT "playerId")::int AS players FROM public.player_pitch_points GROUP BY 1, 2 ORDER BY 2 DESC, 1`,
    } : null
    return { migrations, provenanceColumns: schema, players, stats, events, matchStats, playerCoverage }
  }, { timeout: 15000 })
  console.log(JSON.stringify(report, null, 2))
}

audit().catch((error: { code?: string; errorCode?: string; meta?: { code?: string } }) => {
  const state = error.meta?.code
  const details = state && /^[A-Z0-9]{5}$/.test(state) ? `, SQLSTATE ${state}` : ''
  console.error(`Analytics audit failed (${error.code ?? error.errorCode ?? 'unknown error'}${details})`)
  process.exitCode = 1
}).finally(() => database.$disconnect())
