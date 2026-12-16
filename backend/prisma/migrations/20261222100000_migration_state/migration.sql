-- Startup migration check: lets the runtime role (acrms_app, which has no access to
-- _prisma_migrations) read the applied migration names and their state, so the backend refuses
-- to start against a database that is behind (pending) or ahead (unknown migrations) of the code.
BEGIN;

CREATE OR REPLACE FUNCTION app_migration_state()
RETURNS TABLE (migration_name text, finished boolean, rolled_back boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT m.migration_name::text, m.finished_at IS NOT NULL, m.rolled_back_at IS NOT NULL
  FROM _prisma_migrations m
$$;

REVOKE ALL ON FUNCTION app_migration_state() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_migration_state() TO acrms_app;

COMMIT;
