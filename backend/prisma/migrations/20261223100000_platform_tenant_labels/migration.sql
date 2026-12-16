-- Platform-wide audit list: names and Firm IDs of the tenants its rows refer to. `tenants` is
-- under forced RLS, so the platform (running as acrms_app without a tenant context) reads only
-- these three columns of the given ids through this SECURITY DEFINER function (no business data).
BEGIN;

CREATE FUNCTION platform_tenant_labels(p_ids uuid[])
  RETURNS TABLE (id uuid, name text, "firmCode" text)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ SELECT t."id", t."name", t."firmCode" FROM "tenants" t WHERE t."id" = ANY(p_ids) $$;

REVOKE ALL ON FUNCTION platform_tenant_labels(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_tenant_labels(uuid[]) TO acrms_app;

COMMIT;
