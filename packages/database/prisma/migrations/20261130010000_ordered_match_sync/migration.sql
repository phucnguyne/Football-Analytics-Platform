BEGIN;

ALTER TABLE public.matches ADD COLUMN "providerUpdatedAt" timestamptz(3),
    ADD COLUMN "providerFetchedAt" timestamptz(3);

ALTER TABLE public.seasons ADD COLUMN "standingsFetchedAt" timestamptz(3);

CREATE TABLE public.live_feed_state (
    id integer PRIMARY KEY,
    "providerCheckedAt" timestamptz(3) NOT NULL
);

CREATE OR REPLACE FUNCTION public.apply_live_match_updates(updates jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
    incoming record;
    fixture record;
    previous_score record;
    kickoff timestamp;
    status_changed boolean;
    match_changed boolean;
    score_changed boolean;
    processed integer := 0;
    changed integer := 0;
    accepted integer := 0;
BEGIN
    FOR incoming IN
        SELECT *
        FROM jsonb_to_recordset(updates) AS source(
            match_id integer, status public."MatchStatus", minute integer, score_id text,
            home_goals integer, away_goals integer, home_half integer, away_half integer,
            winner public."Winner", duration public."Duration",
            provider_updated_at timestamptz, fetched_at timestamptz, kickoff_at timestamptz
        )
        ORDER BY match_id
    LOOP
        SELECT m.status, m.minute, m."utcDate", m."providerUpdatedAt" INTO fixture
        FROM public.matches AS m WHERE m.id = incoming.match_id FOR UPDATE;
        IF NOT FOUND THEN CONTINUE; END IF;
        processed := processed + 1;

        IF incoming.fetched_at IS NOT NULL THEN
            UPDATE public.matches SET "providerFetchedAt" = GREATEST("providerFetchedAt", incoming.fetched_at)
            WHERE id = incoming.match_id AND ("providerFetchedAt" IS NULL OR "providerFetchedAt" < incoming.fetched_at);
        END IF;
        IF fixture."providerUpdatedAt" IS NOT NULL AND
           (incoming.provider_updated_at IS NULL OR incoming.provider_updated_at <= fixture."providerUpdatedAt") THEN
            CONTINUE;
        END IF;
        -- During rollout, the previous writer can run until the first ordered update.
        IF incoming.provider_updated_at IS NULL AND incoming.fetched_at IS NOT NULL THEN CONTINUE; END IF;
        kickoff := COALESCE(incoming.kickoff_at AT TIME ZONE 'UTC', fixture."utcDate");
        IF fixture.status = 'FINISHED' AND incoming.status IN ('SCHEDULED', 'TIMED', 'IN_PLAY', 'PAUSED')
           AND (incoming.provider_updated_at IS NULL OR kickoff <= fixture."utcDate") THEN
            CONTINUE;
        END IF;
        IF incoming.status = 'FINISHED' AND (incoming.home_goals IS NULL OR incoming.away_goals IS NULL) THEN
            CONTINUE;
        END IF;

        accepted := accepted + 1;
        SELECT s."homeTeamGoals", s."awayTeamGoals", s."homeTeamGoalsHT", s."awayTeamGoalsHT", s.winner, s.duration
        INTO previous_score FROM public.match_scores AS s WHERE s."matchId" = incoming.match_id;
        status_changed := fixture.status IS DISTINCT FROM incoming.status;
        match_changed := status_changed OR fixture.minute IS DISTINCT FROM incoming.minute OR kickoff IS DISTINCT FROM fixture."utcDate";
        score_changed := incoming.home_goals IS NOT NULL AND incoming.away_goals IS NOT NULL AND (
            NOT FOUND OR ROW(previous_score."homeTeamGoals", previous_score."awayTeamGoals",
                previous_score."homeTeamGoalsHT", previous_score."awayTeamGoalsHT", previous_score.winner, previous_score.duration)
                IS DISTINCT FROM ROW(incoming.home_goals, incoming.away_goals, incoming.home_half,
                    incoming.away_half, incoming.winner, incoming.duration)
        );

        IF match_changed OR score_changed OR incoming.provider_updated_at IS NOT NULL THEN
            UPDATE public.matches
            SET status = incoming.status, minute = incoming.minute, "utcDate" = kickoff,
                "lastUpdated" = CASE WHEN match_changed OR score_changed THEN clock_timestamp() AT TIME ZONE 'UTC' ELSE "lastUpdated" END,
                "providerUpdatedAt" = COALESCE(incoming.provider_updated_at, "providerUpdatedAt")
            WHERE id = incoming.match_id;
            IF match_changed OR score_changed THEN changed := changed + 1; END IF;
        END IF;

        IF kickoff > fixture."utcDate" AND incoming.status IN ('SCHEDULED', 'TIMED', 'POSTPONED')
            AND incoming.home_goals IS NULL AND incoming.away_goals IS NULL THEN
            DELETE FROM public.match_scores WHERE "matchId" = incoming.match_id;
        END IF;

        -- Update the score on a status transition too, so the push trigger observes full time
        -- even when the score is unchanged from the last minute of play.
        IF score_changed OR (status_changed AND incoming.home_goals IS NOT NULL AND incoming.away_goals IS NOT NULL) THEN
            INSERT INTO public.match_scores (id, "matchId", "homeTeamGoals", "awayTeamGoals",
                "homeTeamGoalsHT", "awayTeamGoalsHT", winner, duration)
            VALUES (incoming.score_id, incoming.match_id, incoming.home_goals, incoming.away_goals,
                incoming.home_half, incoming.away_half, incoming.winner, incoming.duration)
            ON CONFLICT ("matchId") DO UPDATE SET
                "homeTeamGoals" = EXCLUDED."homeTeamGoals", "awayTeamGoals" = EXCLUDED."awayTeamGoals",
                "homeTeamGoalsHT" = EXCLUDED."homeTeamGoalsHT", "awayTeamGoalsHT" = EXCLUDED."awayTeamGoalsHT",
                winner = EXCLUDED.winner, duration = EXCLUDED.duration;
        END IF;
    END LOOP;
    RETURN jsonb_build_object('processed', processed, 'changed', changed, 'accepted', accepted);
END;
$$;


CREATE FUNCTION public.apply_live_match_updates(updates jsonb, provider_poll_at timestamptz) RETURNS jsonb
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE result jsonb;
BEGIN
    result := public.apply_live_match_updates(updates);
    IF provider_poll_at IS NOT NULL THEN
        INSERT INTO public.live_feed_state (id, "providerCheckedAt") VALUES (1, provider_poll_at)
        ON CONFLICT (id) DO UPDATE SET
            "providerCheckedAt" = GREATEST(public.live_feed_state."providerCheckedAt", EXCLUDED."providerCheckedAt");
    END IF;
    RETURN result;
END;
$$;

ALTER TABLE public.live_feed_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.live_feed_state FROM PUBLIC;
REVOKE ALL ON FUNCTION public.apply_live_match_updates(jsonb, timestamptz) FROM PUBLIC;
DO $$
DECLARE client_role text;
BEGIN
    FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
        EXECUTE format('REVOKE ALL ON public.live_feed_state FROM %I', client_role);
        EXECUTE format('REVOKE ALL ON FUNCTION public.apply_live_match_updates(jsonb, timestamptz) FROM %I', client_role);
    END LOOP;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT SELECT, INSERT, UPDATE ON public.live_feed_state TO service_role;
        GRANT EXECUTE ON FUNCTION public.apply_live_match_updates(jsonb, timestamptz) TO service_role;
    END IF;
END
$$;

COMMIT;
