ALTER TABLE "pitch_api_player_aliases" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "pitch_api_player_aliases" FROM PUBLIC;
REVOKE ALL ON SEQUENCE "players_id_seq" FROM PUBLIC;

DO $$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON public.pitch_api_player_aliases FROM %I', client_role);
      EXECUTE format('REVOKE ALL ON SEQUENCE public.players_id_seq FROM %I', client_role);
    END IF;
  END LOOP;
END $$;
