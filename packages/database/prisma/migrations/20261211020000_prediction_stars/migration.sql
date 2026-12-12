BEGIN;

CREATE TYPE public."PredictionMode" AS ENUM ('RESULT', 'SCORE');

ALTER TABLE public.users ADD COLUMN stars INTEGER NOT NULL DEFAULT 0,
    ADD CONSTRAINT users_stars_nonnegative CHECK (stars >= 0);

ALTER TABLE public.predictions
    ADD COLUMN mode public."PredictionMode" NOT NULL DEFAULT 'RESULT',
    ADD COLUMN "homeGoals" INTEGER,
    ADD COLUMN "awayGoals" INTEGER,
    ADD COLUMN stake INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN payout INTEGER,
    ADD CONSTRAINT predictions_score_mode CHECK (
        (mode = 'RESULT' AND "homeGoals" IS NULL AND "awayGoals" IS NULL)
        OR (mode = 'SCORE' AND "homeGoals" IS NOT NULL AND "awayGoals" IS NOT NULL
            AND "homeGoals" BETWEEN 0 AND 99 AND "awayGoals" BETWEEN 0 AND 99)
    ),
    ADD CONSTRAINT predictions_star_amounts CHECK (stake IN (0, 1) AND (payout IS NULL OR (stake = 1 AND payout BETWEEN 0 AND 2)));

DROP INDEX public."predictions_userId_matchId_key";
CREATE UNIQUE INDEX "predictions_userId_matchId_mode_key" ON public.predictions ("userId", "matchId", mode);
CREATE INDEX "predictions_matchId_idx" ON public.predictions ("matchId");

CREATE TABLE public.star_grants (
    id UUID PRIMARY KEY,
    "userId" TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE ON UPDATE CASCADE,
    "adminId" TEXT REFERENCES public.users(id) ON DELETE SET NULL ON UPDATE CASCADE,
    amount INTEGER NOT NULL CHECK (amount BETWEEN 1 AND 10000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "star_grants_userId_idx" ON public.star_grants ("userId");
ALTER TABLE public.star_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.star_grants FROM PUBLIC;

CREATE FUNCTION public.settle_star_predictions() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    fixture_id INTEGER;
    result RECORD;
    award RECORD;
BEGIN
    IF TG_TABLE_NAME = 'matches' THEN fixture_id := NEW.id;
    ELSE fixture_id := NEW."matchId";
    END IF;

    SELECT m.status, s."homeTeamGoals" AS home, s."awayTeamGoals" AS away
      INTO result FROM public.matches m LEFT JOIN public.match_scores s ON s."matchId" = m.id
      WHERE m.id = fixture_id;
    IF NOT FOUND OR (result.status IS DISTINCT FROM 'CANCELLED' AND
        (result.status IS DISTINCT FROM 'FINISHED' OR result.home IS NULL OR result.away IS NULL)) THEN
        RETURN NULL;
    END IF;

    FOR award IN
        WITH evaluated AS (
            SELECT id, CASE WHEN result.status = 'CANCELLED' THEN NULL
                WHEN mode = 'SCORE' THEN "homeGoals" = result.home AND "awayGoals" = result.away
                WHEN result.home > result.away THEN prediction = 'HOME_WIN'
                WHEN result.home < result.away THEN prediction = 'AWAY_WIN'
                ELSE prediction = 'DRAW' END AS won
            FROM public.predictions
            WHERE "matchId" = fixture_id AND stake = 1 AND payout IS NULL
        ), paid AS (
            UPDATE public.predictions p
            SET correct = e.won, payout = CASE WHEN e.won THEN 2 WHEN e.won IS NULL THEN 1 ELSE 0 END
            FROM evaluated e WHERE p.id = e.id AND p.payout IS NULL
            RETURNING p."userId", p.payout
        )
        SELECT "userId", SUM(payout)::integer AS stars FROM paid WHERE payout > 0
        GROUP BY "userId" ORDER BY "userId"
    LOOP
        UPDATE public.users SET stars = stars + award.stars WHERE id = award."userId";
    END LOOP;
    RETURN NULL;
END;
$$;

-- Use the final match and score together when the feed writes both in one transaction.
CREATE CONSTRAINT TRIGGER settle_predictions_on_status
    AFTER UPDATE OF status ON public.matches DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
    WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status IN ('FINISHED', 'CANCELLED'))
    EXECUTE FUNCTION public.settle_star_predictions();

CREATE CONSTRAINT TRIGGER settle_predictions_on_score
    AFTER INSERT OR UPDATE OF "homeTeamGoals", "awayTeamGoals" ON public.match_scores
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.settle_star_predictions();

REVOKE ALL ON FUNCTION public.settle_star_predictions() FROM PUBLIC;
DO $$
DECLARE client_role TEXT;
BEGIN
    FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
        EXECUTE format('REVOKE ALL ON TABLE public.star_grants FROM %I', client_role);
        EXECUTE format('REVOKE ALL ON FUNCTION public.settle_star_predictions() FROM %I', client_role);
    END LOOP;
END
$$;

COMMIT;
