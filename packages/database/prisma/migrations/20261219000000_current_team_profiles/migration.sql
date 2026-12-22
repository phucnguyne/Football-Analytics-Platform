ALTER TABLE "teams"
    ADD COLUMN "profileSnapshot" JSONB,
    ADD COLUMN "profileFetchedAt" TIMESTAMPTZ(3),
    ADD COLUMN "coachProfile" JSONB;

ALTER TABLE "player_teams"
    ADD COLUMN "rosterCurrent" BOOLEAN NOT NULL DEFAULT TRUE;
