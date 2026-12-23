BEGIN;

-- Credentials are provisioned separately. Neither application role owns schema objects.
DO $$
DECLARE role_name text;
BEGIN
    FOREACH role_name IN ARRAY ARRAY['football_web', 'football_ingest'] LOOP
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) THEN
            EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', role_name);
        END IF;
        IF EXISTS (SELECT FROM pg_roles WHERE rolname = role_name AND
            (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls))
            OR EXISTS (SELECT FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.member WHERE r.rolname = role_name) THEN
            RAISE EXCEPTION 'Unexpected elevated privileges for %', role_name;
        END IF;
    END LOOP;
END $$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO football_web, football_ingest;

-- The migration owner creates application objects. Remove automatic browser grants.
-- Supabase's managed owner can only be changed by a role allowed to manage it.
DO $$
DECLARE owner_name text; browser_role text;
BEGIN
    FOR owner_name IN SELECT rolname FROM pg_roles WHERE rolname IN (current_user, 'supabase_admin') LOOP
        IF owner_name <> current_user AND NOT pg_has_role(current_user, owner_name, 'MEMBER') THEN
            RAISE NOTICE 'Default privileges of managed role % require its administrator', owner_name;
            CONTINUE;
        END IF;
        EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC', owner_name);
        FOR browser_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
            EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON TABLES FROM %I', owner_name, browser_role);
            EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', owner_name, browser_role);
            EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', owner_name, browser_role);
        END LOOP;
    END LOOP;
END $$;

GRANT SELECT ON public.leagues, public.seasons, public.teams, public.team_seasons,
    public.players, public.pitch_api_player_aliases, public.player_teams, public.matches, public.match_scores, public.match_events,
    public.match_statistics, public.match_lineups, public.standings, public.team_stats,
    public.player_stats, public.opta_player_seasons, public.api_football_player_seasons,
    public.player_match_stats, public.soccer_data_player_match_stats, public.player_pitch_points,
    public.live_feed_state, public.live_match_updates TO football_web;

-- Team profiles and roster identities can be refreshed by the web API.
GRANT UPDATE ("coachProfile") ON public.teams TO football_web;
GRANT INSERT, UPDATE ON public.players, public.player_teams TO football_web;
-- SELECT FOR SHARE in prediction placement requires UPDATE on at least one column.
GRANT UPDATE ("rawData") ON public.matches TO football_web;
GRANT SELECT, INSERT, UPDATE ON public.users, public.predictions TO football_web;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sessions, public.login_attempts,
    public.auth_tokens, public.auth_email_jobs, public.favorites, public.push_subscriptions,
    public.push_deliveries, public.match_comments, public.match_insights, public.insight_budget TO football_web;
GRANT SELECT, INSERT ON public.star_grants TO football_web;
GRANT SELECT ON public.star_transactions TO football_web;
GRANT USAGE, SELECT ON SEQUENCE public.players_id_seq, public.match_comments_id_seq TO football_web;

-- Importers may reconcile football records. Parent fixture/team deletion can cascade
-- into user-owned predictions and favorites, so it remains reserved to migrations.
GRANT SELECT, INSERT, UPDATE ON public.leagues, public.seasons, public.teams,
    public.team_seasons, public.players, public.player_teams, public.matches,
    public.pitch_api_player_aliases, public.team_stats, public.player_stats,
    public.opta_player_seasons, public.api_football_player_seasons, public.player_match_stats,
    public.match_statistics, public.match_lineups, public.sync_logs, public.live_feed_state TO football_ingest;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.match_scores, public.match_events,
    public.standings, public.soccer_data_player_match_stats, public.player_pitch_points TO football_ingest;
GRANT SELECT ON public.live_match_updates TO football_ingest;
GRANT USAGE, SELECT ON SEQUENCE public.seasons_id_seq, public.players_id_seq TO football_ingest;

GRANT EXECUTE ON FUNCTION public.apply_live_match_updates(jsonb),
    public.apply_live_match_updates(jsonb, timestamptz) TO football_ingest;
GRANT EXECUTE ON FUNCTION public.normalize_account_email(text) TO football_web;

-- These are server-side roles. RLS permits access only where a corresponding SQL
-- grant exists. The web routes still enforce individual account authorization.
DO $$
DECLARE role_name text; table_name text;
BEGIN
    FOREACH role_name IN ARRAY ARRAY['football_web', 'football_ingest'] LOOP
        FOR table_name IN
            SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
                AND EXISTS (SELECT FROM aclexplode(c.relacl) a JOIN pg_roles r ON r.oid = a.grantee
                    WHERE r.rolname = role_name AND a.privilege_type = 'SELECT')
        LOOP
            EXECUTE format('CREATE POLICY %I ON public.%I TO %I USING (true) WITH CHECK (true)',
                role_name, table_name, role_name);
        END LOOP;
    END LOOP;
END $$;

-- Existing app-owned helper functions and sequences are private as well.
REVOKE ALL ON SEQUENCE public.seasons_id_seq, public.players_id_seq,
    public.match_comments_id_seq, public.star_transactions_id_seq FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.normalize_account_email(text),
    public.set_normalized_account_email(), public.enqueue_match_push() FROM PUBLIC;
DO $$
DECLARE browser_role text;
BEGIN
    FOR browser_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
        EXECUTE format('REVOKE ALL ON SEQUENCE public.seasons_id_seq, public.players_id_seq,
            public.match_comments_id_seq, public.star_transactions_id_seq FROM %I', browser_role);
        EXECUTE format('REVOKE EXECUTE ON FUNCTION public.normalize_account_email(text),
            public.set_normalized_account_email(), public.enqueue_match_push() FROM %I', browser_role);
    END LOOP;
END $$;

COMMIT;
