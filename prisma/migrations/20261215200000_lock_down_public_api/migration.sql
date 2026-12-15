-- Supabase exposes the public schema through its Data API to anyone holding the
-- project's publishable (anon) key. The app only talks to Postgres directly as the
-- table owner, so turn row-level security on everywhere (no policies = no access
-- through the API) and revoke Supabase's API roles. Harmless on plain Postgres:
-- the owner bypasses RLS, and the role block is skipped when the roles don't exist.
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
  END IF;
END $$;

-- Tables added by later migrations get RLS automatically.
CREATE OR REPLACE FUNCTION public.enable_rls_on_new_tables() RETURNS event_trigger
LANGUAGE plpgsql AS $$
DECLARE obj record;
BEGIN
  FOR obj IN SELECT * FROM pg_event_trigger_ddl_commands() WHERE command_tag = 'CREATE TABLE' AND schema_name = 'public' LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', obj.object_identity);
  END LOOP;
END $$;

-- Creating event triggers needs elevated rights; if the host refuses, carry on
-- (new migrations must then enable RLS on new tables themselves).
DO $$
BEGIN
  DROP EVENT TRIGGER IF EXISTS enable_rls_on_new_tables;
  CREATE EVENT TRIGGER enable_rls_on_new_tables ON ddl_command_end
    WHEN TAG IN ('CREATE TABLE') EXECUTE FUNCTION public.enable_rls_on_new_tables();
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Event trigger not created (insufficient privilege); enable RLS in each new migration.';
END $$;
