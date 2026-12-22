-- Preserve existing provider IDs and allocate local IDs for profiles with no Football-data ID.
CREATE SEQUENCE "players_id_seq" AS integer START WITH 1500000000 MAXVALUE 2147483647;
ALTER SEQUENCE "players_id_seq" OWNED BY "players"."id";
ALTER TABLE "players" ALTER COLUMN "id" SET DEFAULT nextval('"players_id_seq"'::regclass);
SELECT setval('"players_id_seq"', GREATEST(1499999999, COALESCE((SELECT MAX("id") FROM "players"), 0)), true);

ALTER TABLE "players"
  ADD COLUMN "pitchApiId" TEXT,
  ADD COLUMN "footballDataId" INTEGER,
  ADD COLUMN "pitchApiLastSeenAt" TIMESTAMPTZ(3);

CREATE UNIQUE INDEX "players_pitchApiId_key" ON "players"("pitchApiId");
CREATE UNIQUE INDEX "players_footballDataId_key" ON "players"("footballDataId");
