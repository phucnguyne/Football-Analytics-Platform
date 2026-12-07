ALTER TYPE "PlayerPitchSource" ADD VALUE 'SOCCER_DATA_SHOTS';
ALTER TYPE "PlayerPitchSource" ADD VALUE 'SOCCER_DATA_TOUCHES';

CREATE TABLE "soccer_data_player_match_stats" (
  "matchId" INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "playerId" INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "teamId" INTEGER NOT NULL,
  "minutes" INTEGER NOT NULL,
  "rating" DOUBLE PRECISION,
  "goals" INTEGER,
  "assists" INTEGER,
  "saves" INTEGER,
  "xG" DOUBLE PRECISION,
  "xA" DOUBLE PRECISION,
  "shots" INTEGER,
  "shotsOnTarget" INTEGER,
  "passes" INTEGER,
  "passesCompleted" INTEGER,
  "keyPasses" INTEGER,
  "tackles" INTEGER,
  "interceptions" INTEGER,
  "clearances" INTEGER,
  "recoveries" INTEGER,
  "aerialDuelsWon" INTEGER,
  "touches" INTEGER,
  PRIMARY KEY ("matchId", "playerId")
);
CREATE INDEX "soccer_data_player_match_stats_playerId_idx" ON "soccer_data_player_match_stats" ("playerId");
ALTER TABLE "soccer_data_player_match_stats" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "soccer_data_player_match_stats" FROM PUBLIC;
DO $$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON public.soccer_data_player_match_stats FROM %I', client_role);
    END IF;
  END LOOP;
END $$;
