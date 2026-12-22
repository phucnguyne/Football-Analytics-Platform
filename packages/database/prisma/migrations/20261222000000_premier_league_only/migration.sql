BEGIN;

-- The platform now supports the English Premier League only. Preserve the local
-- primary key (historical StatsBomb imports use a different ID from football-data.org).
LOCK TABLE public.leagues, public.seasons, public.matches, public.teams, public.players IN SHARE ROW EXCLUSIVE MODE;

CREATE TEMP TABLE removed_matches ON COMMIT DROP AS
SELECT m.id FROM public.matches m JOIN public.leagues l ON l.id = m."leagueId"
WHERE l.name <> 'Premier League';
CREATE TEMP TABLE removed_seasons ON COMMIT DROP AS
SELECT s.id FROM public.seasons s JOIN public.leagues l ON l.id = s."leagueId"
WHERE l.name <> 'Premier League';

-- Keep clubs that have appeared in any EPL season, including relegated clubs.
CREATE TEMP TABLE epl_teams ON COMMIT DROP AS
SELECT ts."teamId" AS id FROM public.team_seasons ts JOIN public.seasons s ON s.id = ts."seasonId"
JOIN public.leagues l ON l.id = s."leagueId" WHERE l.name = 'Premier League'
UNION
SELECT st."teamId" FROM public.standings st JOIN public.seasons s ON s.id = st."seasonId"
JOIN public.leagues l ON l.id = s."leagueId" WHERE l.name = 'Premier League'
UNION
SELECT m."homeTeamId" FROM public.matches m JOIN public.leagues l ON l.id = m."leagueId" WHERE l.name = 'Premier League'
UNION
SELECT m."awayTeamId" FROM public.matches m JOIN public.leagues l ON l.id = m."leagueId" WHERE l.name = 'Premier League'
UNION
SELECT t."teamId" FROM public.team_stats t JOIN public.seasons s ON s.id = t."seasonId"
JOIN public.leagues l ON l.id = s."leagueId" WHERE l.name = 'Premier League'
UNION
SELECT p."teamId" FROM public.api_football_player_seasons p JOIN public.seasons s ON s.id = p."seasonId"
JOIN public.leagues l ON l.id = s."leagueId" WHERE l.name = 'Premier League'
UNION
SELECT p."teamId" FROM public.opta_player_seasons p JOIN public.seasons s ON s.id = p."seasonId"
JOIN public.leagues l ON l.id = s."leagueId" WHERE l.name = 'Premier League';

-- Return outstanding stakes on removed fixtures before the prediction rows cascade.
-- The Star ledger retains the refund and all previously settled wallet movements.
WITH refunded AS (
    UPDATE public.predictions p SET payout = 1, correct = NULL, "settledAt" = clock_timestamp() AT TIME ZONE 'UTC'
    WHERE p."matchId" IN (SELECT id FROM removed_matches) AND p.stake = 1 AND p.payout IS NULL
    RETURNING p."userId", p.stake
), credits AS (
    SELECT "userId", SUM(stake)::int AS amount FROM refunded GROUP BY "userId"
)
UPDATE public.users u SET stars = u.stars + c.amount FROM credits c WHERE u.id = c."userId";

-- These tables contain soft references, so clean them before removing fixtures.
DELETE FROM public.push_deliveries WHERE "matchId" IN (SELECT id FROM removed_matches);
DELETE FROM public.player_pitch_points
WHERE source IN ('SOCCER_DATA_SHOTS', 'SOCCER_DATA_TOUCHES', 'PITCH_API_ACTIONS')
  AND "externalMatchId" IN (SELECT id::text FROM removed_matches);
DELETE FROM public.player_stats WHERE "seasonId" IN (SELECT id FROM removed_seasons);
DELETE FROM public.team_stats WHERE "seasonId" IN (SELECT id FROM removed_seasons);
DELETE FROM public.favorites WHERE ("entityType" = 'MATCH' AND "entityId" IN (SELECT id::text FROM removed_matches))
    OR ("entityType" = 'LEAGUE' AND "entityId" IN (SELECT id::text FROM public.leagues WHERE name <> 'Premier League'));

DELETE FROM public.matches WHERE id IN (SELECT id FROM removed_matches);
DELETE FROM public.leagues WHERE name <> 'Premier League';

-- Preserve identities linked to retained club careers, appearances or verified stats.
CREATE TEMP TABLE epl_players ON COMMIT DROP AS
SELECT "playerId" AS id FROM public.player_teams WHERE "teamId" IN (SELECT id FROM epl_teams)
UNION SELECT "playerId" FROM public.match_lineups
UNION SELECT "playerId" FROM public.match_events WHERE "playerId" IS NOT NULL
UNION SELECT "relatedPlayerId" FROM public.match_events WHERE "relatedPlayerId" IS NOT NULL
UNION SELECT "playerId" FROM public.player_match_stats
UNION SELECT "playerId" FROM public.soccer_data_player_match_stats
UNION SELECT "playerId" FROM public.api_football_player_seasons
UNION SELECT "playerId" FROM public.opta_player_seasons
UNION SELECT p."playerId" FROM public.player_stats p JOIN public.seasons s ON s.id = p."seasonId";

DELETE FROM public.favorites WHERE ("entityType" = 'TEAM' AND NOT EXISTS (SELECT 1 FROM epl_teams t WHERE t.id::text = "entityId"))
    OR ("entityType" = 'PLAYER' AND NOT EXISTS (SELECT 1 FROM epl_players p WHERE p.id::text = "entityId"));
DELETE FROM public.players WHERE id NOT IN (SELECT id FROM epl_players);

-- Retained EPL players may have played at other clubs. Keep those career
-- references while removing clubs with no remaining EPL or career relationship.
DELETE FROM public.teams t WHERE NOT EXISTS (SELECT 1 FROM epl_teams e WHERE e.id = t.id)
    AND NOT EXISTS (SELECT 1 FROM public.player_teams pt WHERE pt."teamId" = t.id)
    AND NOT EXISTS (SELECT 1 FROM public.match_lineups ml WHERE ml."teamId" = t.id)
    AND NOT EXISTS (SELECT 1 FROM public.api_football_player_seasons ps WHERE ps."teamId" = t.id)
    AND NOT EXISTS (SELECT 1 FROM public.opta_player_seasons ps WHERE ps."teamId" = t.id);

-- Block stale import jobs and accidental reintroduction of unsupported leagues.
ALTER TABLE public.leagues ADD CONSTRAINT leagues_premier_league_only CHECK (name = 'Premier League');

COMMIT;
