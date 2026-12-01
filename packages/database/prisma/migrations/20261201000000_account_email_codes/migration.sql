ALTER TABLE "auth_tokens"
    ADD COLUMN "codeHash" text,
    ADD COLUMN "failedAttempts" integer NOT NULL DEFAULT 0;
