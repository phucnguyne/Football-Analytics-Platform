CREATE TABLE "pitch_api_player_aliases" (
  "sourceId" TEXT NOT NULL,
  "playerId" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  CONSTRAINT "pitch_api_player_aliases_pkey" PRIMARY KEY ("sourceId"),
  CONSTRAINT "pitch_api_player_aliases_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "pitch_api_player_aliases_playerId_idx" ON "pitch_api_player_aliases"("playerId");
