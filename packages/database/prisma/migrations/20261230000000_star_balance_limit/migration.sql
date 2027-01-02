BEGIN;

LOCK TABLE public.users IN SHARE ROW EXCLUSIVE MODE;

-- Signed entries preserve the actor and request ID for grants and revocations.
ALTER TABLE public.star_grants DROP CONSTRAINT star_grants_amount_check,
    ADD CONSTRAINT star_grants_amount_check CHECK (amount BETWEEN -10000 AND 10000 AND amount <> 0);

CREATE OR REPLACE FUNCTION public.record_granted_star_transaction() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    INSERT INTO public.star_transactions ("eventKey", "userId", kind, amount, "occurredAt")
    VALUES (
        (CASE WHEN NEW.amount > 0 THEN 'grant:' ELSE 'revoke:' END) || NEW.id::text,
        NEW."userId",
        CASE WHEN NEW.amount > 0 THEN 'GRANT'::public."StarTransactionKind" ELSE 'ADJUSTMENT'::public."StarTransactionKind" END,
        NEW.amount,
        NEW."createdAt"
    );
    RETURN NEW;
END;
$$;

-- Existing excess becomes a ledger adjustment.
UPDATE public.users SET stars = 10000 WHERE stars > 10000;
ALTER TABLE public.users ADD CONSTRAINT users_stars_maximum CHECK (stars <= 10000);

-- Credits from match settlement can still settle when the wallet is full.
CREATE FUNCTION public.cap_star_balance() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    NEW.stars := LEAST(NEW.stars, 10000);
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.cap_star_balance() FROM PUBLIC;
DO $$
DECLARE client_role TEXT;
BEGIN
    FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.cap_star_balance() FROM %I', client_role);
    END LOOP;
END;
$$;
CREATE TRIGGER cap_star_balance BEFORE UPDATE OF stars ON public.users
    FOR EACH ROW WHEN (NEW.stars > 10000) EXECUTE FUNCTION public.cap_star_balance();

-- Reconcile overflow even when the posted payout leaves the capped balance unchanged.
DROP TRIGGER record_star_balance_adjustment ON public.users;
CREATE TRIGGER record_star_balance_adjustment AFTER UPDATE OF stars ON public.users
    FOR EACH ROW EXECUTE FUNCTION public.record_star_balance_adjustment();

COMMIT;
