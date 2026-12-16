-- Platform phase 2: the tenant lookup before login also returns trialEndsAt (a TRIAL tenant may
-- sign in until its trial ends), and the platform can check whether a slug was ever used.

-- The return type changes, so the function is dropped and created again.
DROP FUNCTION resolve_tenant_by_slug(text);
CREATE FUNCTION resolve_tenant_by_slug(p_slug text)
  RETURNS TABLE (id uuid, name text, slug text, status "TenantStatus", "trialEndsAt" timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT t."id", t."name", t."slug", t."status", t."trialEndsAt"
    FROM "tenants" t
    WHERE t."slug" = lower(p_slug) AND t."deletedAt" IS NULL
  $$;
REVOKE ALL ON FUNCTION resolve_tenant_by_slug(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resolve_tenant_by_slug(text) TO acrms_app;

-- True when any tenant row (deleted ones too: the unique index covers them) has this slug.
CREATE FUNCTION platform_slug_taken(p_slug text)
  RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ SELECT EXISTS (SELECT 1 FROM "tenants" WHERE "slug" = lower(p_slug)) $$;
REVOKE ALL ON FUNCTION platform_slug_taken(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_slug_taken(text) TO acrms_app;
