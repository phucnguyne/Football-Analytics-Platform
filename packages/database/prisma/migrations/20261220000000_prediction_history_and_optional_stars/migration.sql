BEGIN;

-- Freeze wallet writers while the historical ledger and its recording triggers are installed.
LOCK TABLE public.users, public.predictions, public.star_grants IN SHARE ROW EXCLUSIVE MODE;

ALTER TABLE public.predictions ADD COLUMN "lockedAt" TIMESTAMP(3), ADD COLUMN "settledAt" TIMESTAMP(3);
UPDATE public.predictions SET "lockedAt" = "createdAt" WHERE stake = 1;

CREATE TYPE public."StarTransactionKind" AS ENUM ('INITIAL', 'OPENING', 'STAKE', 'PAYOUT', 'REFUND', 'GRANT', 'ADJUSTMENT');
CREATE TABLE public.star_transactions (
    id SERIAL PRIMARY KEY,
    "eventKey" TEXT NOT NULL UNIQUE,
    "userId" TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE ON UPDATE CASCADE,
    "predictionId" TEXT REFERENCES public.predictions(id) ON DELETE SET NULL ON UPDATE CASCADE,
    kind public."StarTransactionKind" NOT NULL,
    amount INTEGER NOT NULL CHECK (amount <> 0),
    "occurredAt" TIMESTAMP(3)
);
CREATE INDEX "star_transactions_userId_id_idx" ON public.star_transactions ("userId", id);
CREATE INDEX "star_transactions_predictionId_idx" ON public.star_transactions ("predictionId");
ALTER TABLE public.star_transactions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.star_transactions FROM PUBLIC;
REVOKE ALL ON SEQUENCE public.star_transactions_id_seq FROM PUBLIC;

-- Preserve historical credits and debits. Earlier payouts did not store the settlement time.
-- The opening entry reconciles the balance with the retained historical records.
WITH events AS (
    SELECT 'stake:' || p.id AS event_key, p."userId" AS user_id, p.id AS prediction_id,
           'STAKE'::public."StarTransactionKind" AS kind, -p.stake AS amount, p."createdAt" AS occurred_at
    FROM public.predictions p WHERE stake = 1
    UNION ALL
    SELECT 'payout:' || p.id, p."userId", p.id,
           CASE WHEN p.payout = 1 THEN 'REFUND' ELSE 'PAYOUT' END::public."StarTransactionKind", p.payout, NULL::timestamp
    FROM public.predictions p WHERE payout > 0
    UNION ALL
    SELECT 'grant:' || g.id::text, g."userId", NULL, 'GRANT'::public."StarTransactionKind", amount, "createdAt"
    FROM public.star_grants g
), opening AS (
    SELECT u.id, (u.stars - COALESCE(SUM(e.amount), 0))::int AS amount
    FROM public.users u LEFT JOIN events e ON e.user_id = u.id GROUP BY u.id, u.stars
), history AS (
    SELECT * FROM events
    UNION ALL
    SELECT 'opening:' || id, id, NULL, 'OPENING'::public."StarTransactionKind", amount, NULL::timestamp
    FROM opening WHERE amount <> 0
)
INSERT INTO public.star_transactions ("eventKey", "userId", "predictionId", kind, amount, "occurredAt")
SELECT event_key, user_id, prediction_id, kind, amount, occurred_at
FROM history ORDER BY occurred_at NULLS FIRST, event_key;

CREATE FUNCTION public.record_initial_star_transaction() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    IF NEW.stars > 0 THEN
        INSERT INTO public.star_transactions ("eventKey", "userId", kind, amount, "occurredAt")
        VALUES ('initial:' || NEW.id, NEW.id, 'INITIAL', NEW.stars, NEW."createdAt");
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER record_initial_star_transaction AFTER INSERT ON public.users
    FOR EACH ROW EXECUTE FUNCTION public.record_initial_star_transaction();

CREATE FUNCTION public.record_granted_star_transaction() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    INSERT INTO public.star_transactions ("eventKey", "userId", kind, amount, "occurredAt")
    VALUES ('grant:' || NEW.id::text, NEW."userId", 'GRANT', NEW.amount, NEW."createdAt");
    RETURN NEW;
END;
$$;
CREATE TRIGGER record_granted_star_transaction AFTER INSERT ON public.star_grants
    FOR EACH ROW EXECUTE FUNCTION public.record_granted_star_transaction();

CREATE FUNCTION public.record_prediction_star_transaction() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    IF NEW.stake = 1 AND (TG_OP = 'INSERT' OR OLD.stake = 0) THEN
        INSERT INTO public.star_transactions ("eventKey", "userId", "predictionId", kind, amount, "occurredAt")
        VALUES ('stake:' || NEW.id, NEW."userId", NEW.id, 'STAKE', -1, NEW."createdAt");
    END IF;
    IF NEW.payout > 0 AND (TG_OP = 'INSERT' OR OLD.payout IS NULL) THEN
        INSERT INTO public.star_transactions ("eventKey", "userId", "predictionId", kind, amount, "occurredAt")
        VALUES ('payout:' || NEW.id, NEW."userId", NEW.id,
            CASE WHEN NEW.payout = 1 THEN 'REFUND' ELSE 'PAYOUT' END::public."StarTransactionKind",
            NEW.payout, COALESCE(NEW."settledAt", clock_timestamp() AT TIME ZONE 'UTC'));
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER record_prediction_star_transaction AFTER INSERT OR UPDATE OF stake, payout ON public.predictions
    FOR EACH ROW EXECUTE FUNCTION public.record_prediction_star_transaction();

-- Record any balance correction that has no corresponding source event, including manual grants.
CREATE FUNCTION public.record_star_balance_adjustment() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE difference INTEGER;
BEGIN
    SELECT (NEW.stars - COALESCE(SUM(amount), 0))::integer INTO difference
    FROM public.star_transactions WHERE "userId" = NEW.id;
    IF difference <> 0 THEN
        INSERT INTO public.star_transactions ("eventKey", "userId", kind, amount, "occurredAt")
        VALUES ('adjustment:' || gen_random_uuid()::text, NEW.id, 'ADJUSTMENT', difference, clock_timestamp() AT TIME ZONE 'UTC');
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER record_star_balance_adjustment AFTER UPDATE OF stars ON public.users FOR EACH ROW
    WHEN (OLD.stars IS DISTINCT FROM NEW.stars) EXECUTE FUNCTION public.record_star_balance_adjustment();

-- Both free and staked predictions are settled from the same final score. Only a stake can pay out.
CREATE OR REPLACE FUNCTION public.settle_star_predictions() RETURNS TRIGGER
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
            WHERE "matchId" = fixture_id AND "settledAt" IS NULL
              AND ((stake = 1 AND payout IS NULL) OR (stake = 0 AND correct IS NULL))
        ), paid AS (
            UPDATE public.predictions p
            SET correct = e.won,
                payout = CASE WHEN p.stake = 0 THEN NULL WHEN e.won THEN 2 WHEN e.won IS NULL THEN 1 ELSE 0 END,
                "settledAt" = clock_timestamp() AT TIME ZONE 'UTC'
            FROM evaluated e WHERE p.id = e.id AND p."settledAt" IS NULL AND p.payout IS NULL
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

REVOKE ALL ON FUNCTION public.record_initial_star_transaction(), public.record_granted_star_transaction(), public.record_prediction_star_transaction(), public.record_star_balance_adjustment() FROM PUBLIC;
DO $$
DECLARE client_role TEXT;
BEGIN
    FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
        EXECUTE format('REVOKE ALL ON TABLE public.star_transactions FROM %I', client_role);
        EXECUTE format('REVOKE ALL ON SEQUENCE public.star_transactions_id_seq FROM %I', client_role);
        EXECUTE format('REVOKE ALL ON FUNCTION public.record_initial_star_transaction(), public.record_granted_star_transaction(), public.record_prediction_star_transaction(), public.record_star_balance_adjustment() FROM %I', client_role);
    END LOOP;
END;
$$;

COMMIT;
