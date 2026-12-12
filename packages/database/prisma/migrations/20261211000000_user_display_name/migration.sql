ALTER TABLE "users"
  ADD COLUMN "displayName" VARCHAR(60),
  ADD COLUMN "profileUpdatedAt" TIMESTAMPTZ(3);
