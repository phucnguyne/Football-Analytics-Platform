CREATE TABLE "opta_player_seasons" (
    "playerId" INTEGER NOT NULL REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "teamId" INTEGER NOT NULL REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "seasonId" INTEGER NOT NULL REFERENCES "seasons"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "exportedAt" TIMESTAMPTZ(3) NOT NULL,
    "matchesPlayed" INTEGER NOT NULL CHECK ("matchesPlayed" > 0),
    "minutesPlayed" INTEGER NOT NULL CHECK ("minutesPlayed" > 0),
    "metrics" JSONB NOT NULL,
    PRIMARY KEY ("playerId", "teamId", "seasonId")
);

ALTER TABLE "opta_player_seasons" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "opta_player_seasons" FROM PUBLIC;
DO $$
DECLARE client_role text;
BEGIN
    FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
        EXECUTE format('REVOKE ALL ON public.opta_player_seasons FROM %I', client_role);
    END LOOP;
END;
$$;
