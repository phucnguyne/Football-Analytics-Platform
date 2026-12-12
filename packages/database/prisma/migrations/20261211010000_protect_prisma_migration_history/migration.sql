DO $$
DECLARE
    app_schema TEXT := current_schema();
    client_role TEXT;
BEGIN
    -- Prisma creates its history table for deploys. Shadow replays may lack it.
    IF to_regclass(format('%I._prisma_migrations', app_schema)) IS NULL THEN
        RETURN;
    END IF;

    EXECUTE format('ALTER TABLE %I._prisma_migrations ENABLE ROW LEVEL SECURITY', app_schema);
    EXECUTE format('REVOKE ALL ON TABLE %I._prisma_migrations FROM PUBLIC', app_schema);

    FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
        EXECUTE format('REVOKE ALL ON TABLE %I._prisma_migrations FROM %I', app_schema, client_role);
    END LOOP;
END
$$;
