-- Single domain for every firm: the tenant is no longer resolved from the request host.
--   * Sign-in finds the firm by its Firm ID (slug) through resolve_tenant_by_slug (unchanged).
--   * Authenticated requests take the tenant from the verified access token + live session row.
--   * The cookie endpoints (refresh, logout, logout-all) and the public invite endpoints have no
--     access token: these two SECURITY DEFINER functions return ONLY the tenant id that owns a
--     refresh-token hash / invite-token hash, so the rest of the flow runs under RLS in that
--     tenant's context. Only SHA-256 hashes are passed in; nothing else is exposed.
-- Plus an optimistic lock on tenants (platform settings edit).

-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_version_check" CHECK ("version" >= 1);

CREATE FUNCTION session_tenant_by_refresh_hash(p_hash text)
  RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ SELECT s."tenantId" FROM "sessions" s WHERE s."refreshTokenHash" = p_hash $$;
REVOKE ALL ON FUNCTION session_tenant_by_refresh_hash(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION session_tenant_by_refresh_hash(text) TO acrms_app;

CREATE FUNCTION invite_tenant_by_token_hash(p_hash text)
  RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ SELECT i."tenantId" FROM "tenant_invites" i WHERE i."tokenHash" = p_hash $$;
REVOKE ALL ON FUNCTION invite_tenant_by_token_hash(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION invite_tenant_by_token_hash(text) TO acrms_app;
