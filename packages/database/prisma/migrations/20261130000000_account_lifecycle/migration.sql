BEGIN;

ALTER TABLE "users" ADD COLUMN "normalizedEmail" text,
    ADD COLUMN "credentialVersion" integer NOT NULL DEFAULT 0;

CREATE FUNCTION public.normalize_account_email(email text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
    SELECT lower(btrim(email, E' \t\n\r\x0b\f') COLLATE "C")
$$;

-- Backfill only unambiguous addresses. Duplicate groups retain their IDs and
-- exact-case login until the owners have confirmed individual addresses.
WITH unique_addresses AS (
    SELECT public.normalize_account_email(email) AS address
    FROM "users" GROUP BY 1 HAVING count(*) = 1
)
UPDATE "users" AS u SET "normalizedEmail" = a.address
FROM unique_addresses a WHERE public.normalize_account_email(u.email) = a.address;
CREATE UNIQUE INDEX "users_normalizedEmail_key" ON "users" ("normalizedEmail");
CREATE INDEX "users_email_lookup_idx" ON "users" (public.normalize_account_email(email));

CREATE FUNCTION public.set_normalized_account_email() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
    NEW."normalizedEmail" := public.normalize_account_email(NEW.email);
    PERFORM pg_advisory_xact_lock(hashtextextended('identity:' || NEW."normalizedEmail", 0));
    IF EXISTS (
        SELECT FROM public.users u WHERE u.id <> NEW.id
        AND public.normalize_account_email(u.email) = NEW."normalizedEmail"
    ) THEN
        RAISE unique_violation USING MESSAGE = 'Normalized account email already exists';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER normalize_account_email BEFORE INSERT OR UPDATE OF email, "normalizedEmail"
ON "users" FOR EACH ROW EXECUTE FUNCTION public.set_normalized_account_email();

CREATE TYPE "AuthPurpose" AS ENUM ('REGISTER', 'LEGACY_VERIFY', 'RESET');
CREATE TABLE "auth_tokens" (
    "hash" text PRIMARY KEY,
    "purpose" "AuthPurpose" NOT NULL,
    "email" text NOT NULL,
    "userId" text REFERENCES "users"(id) ON DELETE CASCADE ON UPDATE CASCADE,
    "callbackPath" text NOT NULL DEFAULT '/',
    "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" timestamptz(3) NOT NULL,
    "consumedAt" timestamptz(3)
);
CREATE INDEX "auth_tokens_purpose_email_idx" ON "auth_tokens" ("purpose", "email");
CREATE INDEX "auth_tokens_expiresAt_idx" ON "auth_tokens" ("expiresAt");

CREATE TABLE "auth_email_jobs" (
    "tokenHash" text PRIMARY KEY REFERENCES "auth_tokens"(hash) ON DELETE CASCADE ON UPDATE CASCADE,
    "payload" text NOT NULL,
    "availableAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" integer NOT NULL DEFAULT 0
);
CREATE INDEX "auth_email_jobs_availableAt_idx" ON "auth_email_jobs" ("availableAt");

ALTER TABLE "auth_tokens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "auth_email_jobs" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "auth_tokens", "auth_email_jobs" FROM PUBLIC;
DO $$
DECLARE client_role text;
BEGIN
    FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
        EXECUTE format('REVOKE ALL ON public.auth_tokens, public.auth_email_jobs FROM %I', client_role);
    END LOOP;
END
$$;

ALTER TABLE "push_subscriptions" ADD COLUMN "sessionId" text;
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_sessionId_fkey"
    FOREIGN KEY ("sessionId") REFERENCES "sessions"(id) ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "push_subscriptions_sessionId_idx" ON "push_subscriptions" ("sessionId");

COMMIT;
