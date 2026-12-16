-- Platform (super admin) app: global platform tables, extended tenants, tenant invites.
-- New enum values cannot be USED in the transaction that adds them (PostgreSQL), so nothing
-- below compares "status" with 'TRIAL'/'CANCELLED' as an enum; the CHECK uses status::text.

-- AlterEnum

ALTER TYPE "TenantStatus" ADD VALUE 'TRIAL';
ALTER TYPE "TenantStatus" ADD VALUE 'CANCELLED';

-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "addressLine1" TEXT,
ADD COLUMN     "addressLine2" TEXT,
ADD COLUMN     "billingEmail" TEXT,
ADD COLUMN     "billingName" TEXT,
ADD COLUMN     "billingPhone" TEXT,
ADD COLUMN     "city" TEXT,
ADD COLUMN     "countryCode" CHAR(2),
ADD COLUMN     "currencyCode" CHAR(3),
ADD COLUMN     "dateFormat" TEXT,
ADD COLUMN     "enabledModules" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "fyStartMonth" SMALLINT,
ADD COLUMN     "gstin" TEXT,
ADD COLUMN     "legalName" TEXT,
ADD COLUMN     "logoKey" TEXT,
ADD COLUMN     "maxBranches" INTEGER,
ADD COLUMN     "maxStorageMb" INTEGER,
ADD COLUMN     "maxUsers" INTEGER,
ADD COLUMN     "pan" TEXT,
ADD COLUMN     "passwordRules" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "planId" UUID,
ADD COLUMN     "postalCode" TEXT,
ADD COLUMN     "primaryColor" TEXT,
ADD COLUMN     "state" TEXT,
ADD COLUMN     "timeZone" TEXT,
ADD COLUMN     "trialEndsAt" TIMESTAMPTZ(3);

-- Backfill the region fields of existing tenants from their company (the oldest one). A tenant
-- without a company (left over by old tests) takes the first reference country and its currency
-- and zone. A fresh database has no tenants, so nothing is hardcoded here.
UPDATE "tenants" t SET
  "legalName"    = t."name",
  "countryCode"  = c."isoCode",
  "currencyCode" = co."baseCurrencyCode",
  "timeZone"     = co."timezone",
  "fyStartMonth" = co."fiscalYearStartMonth"
FROM (
  SELECT DISTINCT ON ("tenantId") "tenantId", "countryId", "baseCurrencyCode", "timezone", "fiscalYearStartMonth"
  FROM "companies" WHERE "deletedAt" IS NULL ORDER BY "tenantId", "createdAt"
) co
JOIN "countries" c ON c."id" = co."countryId"
WHERE co."tenantId" = t."id";

UPDATE "tenants" t SET
  "legalName"    = t."name",
  "countryCode"  = c."isoCode",
  "currencyCode" = c."currencyCode",
  "timeZone"     = c."defaultTimezone",
  "fyStartMonth" = 1
FROM (SELECT * FROM "countries" ORDER BY "isoCode" LIMIT 1) c
WHERE t."countryCode" IS NULL;

-- Existing tenants used the dd/MM/yyyy date picker; they may change it in the platform app.
UPDATE "tenants" SET "dateFormat" = 'dd/MM/yyyy' WHERE "dateFormat" IS NULL;

ALTER TABLE "tenants"
  ALTER COLUMN "legalName" SET NOT NULL,
  ALTER COLUMN "countryCode" SET NOT NULL,
  ALTER COLUMN "currencyCode" SET NOT NULL,
  ALTER COLUMN "timeZone" SET NOT NULL,
  ALTER COLUMN "dateFormat" SET NOT NULL,
  ALTER COLUMN "fyStartMonth" SET NOT NULL;

-- AlterTable: a tenant owner has no password until they accept their invite.
ALTER TABLE "users" ALTER COLUMN "passwordHash" DROP NOT NULL;

-- CreateTable
CREATE TABLE "plans" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "limits" JSONB NOT NULL DEFAULT '{}',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_audit_logs" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "actorId" UUID,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT,
    "tenantId" UUID,
    "reason" TEXT,
    "ip" INET,
    "userAgent" TEXT,
    "before" JSONB,
    "after" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_sessions" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "userId" UUID NOT NULL,
    "refreshTokenHash" TEXT NOT NULL,
    "userAgent" TEXT,
    "ip" INET,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "absoluteExpiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "revokedReason" TEXT,
    "replacedById" UUID,

    CONSTRAINT "platform_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_users" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
    "failedLogins" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ(3),
    "lastLoginAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_invites" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenantId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "usedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenant_invites_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "plans_code_key" ON "plans"("code");

-- CreateIndex
CREATE INDEX "platform_audit_logs_createdAt_idx" ON "platform_audit_logs"("createdAt" DESC);

-- CreateIndex
CREATE INDEX "platform_audit_logs_tenantId_createdAt_idx" ON "platform_audit_logs"("tenantId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "platform_audit_logs_actorId_idx" ON "platform_audit_logs"("actorId");

-- CreateIndex
CREATE INDEX "platform_audit_logs_targetType_targetId_idx" ON "platform_audit_logs"("targetType", "targetId");

-- CreateIndex
CREATE UNIQUE INDEX "platform_sessions_refreshTokenHash_key" ON "platform_sessions"("refreshTokenHash");

-- CreateIndex
CREATE INDEX "platform_sessions_userId_idx" ON "platform_sessions"("userId");

-- CreateIndex
CREATE INDEX "platform_sessions_replacedById_idx" ON "platform_sessions"("replacedById");

-- CreateIndex
CREATE INDEX "platform_sessions_expiresAt_idx" ON "platform_sessions"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "platform_users_email_key" ON "platform_users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_invites_tokenHash_key" ON "tenant_invites"("tokenHash");

-- CreateIndex
CREATE INDEX "tenant_invites_tenantId_idx" ON "tenant_invites"("tenantId");

-- CreateIndex
CREATE INDEX "tenant_invites_tenantId_userId_idx" ON "tenant_invites"("tenantId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_invites_tenantId_id_key" ON "tenant_invites"("tenantId", "id");

-- CreateIndex
CREATE INDEX "tenants_countryCode_idx" ON "tenants"("countryCode");

-- CreateIndex
CREATE INDEX "tenants_currencyCode_idx" ON "tenants"("currencyCode");

-- CreateIndex
CREATE INDEX "tenants_planId_idx" ON "tenants"("planId");

-- AddForeignKey
ALTER TABLE "platform_audit_logs" ADD CONSTRAINT "platform_audit_logs_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "platform_users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "platform_audit_logs" ADD CONSTRAINT "platform_audit_logs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "platform_sessions" ADD CONSTRAINT "platform_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "platform_users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "platform_sessions" ADD CONSTRAINT "platform_sessions_replacedById_fkey" FOREIGN KEY ("replacedById") REFERENCES "platform_sessions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "tenant_invites" ADD CONSTRAINT "tenant_invites_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "tenant_invites" ADD CONSTRAINT "tenant_invites_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "users"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_countryCode_fkey" FOREIGN KEY ("countryCode") REFERENCES "countries"("isoCode") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_currencyCode_fkey" FOREIGN KEY ("currencyCode") REFERENCES "currencies"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- =====================================================================================
-- Hand-written part: CHECKs, append-only trigger, RLS, grants, tenant list function.
-- =====================================================================================

-- ---------------------------------------------------------------- tenants
ALTER TABLE "tenants" DROP CONSTRAINT "tenants_slug_check";
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_slug_check" CHECK (
  "slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  AND char_length("slug") BETWEEN 3 AND 30
  AND "slug" NOT IN ('platform', 'www', 'api', 'admin', 'app', 'staging', 'mail', 'static', 'assets')
);
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_legalName_check" CHECK (btrim("legalName") <> '');
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_fyStartMonth_check" CHECK ("fyStartMonth" BETWEEN 1 AND 12);
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_dateFormat_check"
  CHECK ("dateFormat" IN ('dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd'));
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_limits_check" CHECK (
  ("maxUsers" IS NULL OR "maxUsers" > 0)
  AND ("maxBranches" IS NULL OR "maxBranches" > 0)
  AND ("maxStorageMb" IS NULL OR "maxStorageMb" > 0)
);
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_enabledModules_check" CHECK ("enabledModules" IS NOT NULL);
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_passwordRules_check" CHECK (jsonb_typeof("passwordRules") = 'object');
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_primaryColor_check"
  CHECK ("primaryColor" IS NULL OR "primaryColor" ~ '^#[0-9a-fA-F]{6}$');
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_billingEmail_check"
  CHECK ("billingEmail" IS NULL OR "billingEmail" = lower("billingEmail"));
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_trialEndsAt_check"
  CHECK ("status"::text <> 'TRIAL' OR "trialEndsAt" IS NOT NULL);

-- The platform app creates tenants as acrms_app. It first sets app.tenant_id to the NEW id, so
-- the existing tenant_isolation policy (WITH CHECK "id" = app_current_tenant()) still applies:
-- no RLS bypass. Tenants are never deleted by the app.
GRANT INSERT ON "tenants" TO acrms_app;

-- ---------------------------------------------------------------- plans (global reference)
ALTER TABLE "plans" ADD CONSTRAINT "plans_code_check" CHECK ("code" ~ '^[A-Z][A-Z0-9_]{1,29}$');
ALTER TABLE "plans" ADD CONSTRAINT "plans_limits_check" CHECK (jsonb_typeof("limits") = 'object');
GRANT SELECT ON "plans" TO acrms_app;

-- ---------------------------------------------------------------- platform users and sessions
-- Global tables: no tenantId, no RLS. Only the platform module may use them.
ALTER TABLE "platform_users" ADD CONSTRAINT "platform_users_email_lowercase_check" CHECK ("email" = lower("email"));
ALTER TABLE "platform_users" ADD CONSTRAINT "platform_users_failedLogins_check" CHECK ("failedLogins" >= 0);
ALTER TABLE "platform_sessions" ADD CONSTRAINT "platform_sessions_expiry_check" CHECK ("expiresAt" <= "absoluteExpiresAt");
ALTER TABLE "platform_sessions" ADD CONSTRAINT "platform_sessions_not_self_check"
  CHECK ("replacedById" IS NULL OR "replacedById" <> "id");
-- Never deleted: platform users are deactivated, sessions end with revokedAt.
GRANT SELECT, INSERT, UPDATE ON "platform_users", "platform_sessions" TO acrms_app;

-- ---------------------------------------------------------------- platform_audit_logs: append-only
CREATE FUNCTION platform_audit_logs_block_change() RETURNS trigger
  LANGUAGE plpgsql
  AS $$ BEGIN RAISE EXCEPTION 'platform_audit_logs is append-only (% blocked)', TG_OP; END $$;
CREATE TRIGGER platform_audit_logs_no_update_delete BEFORE UPDATE OR DELETE ON "platform_audit_logs"
  FOR EACH ROW EXECUTE FUNCTION platform_audit_logs_block_change();
CREATE TRIGGER platform_audit_logs_no_truncate BEFORE TRUNCATE ON "platform_audit_logs"
  FOR EACH STATEMENT EXECUTE FUNCTION platform_audit_logs_block_change();
GRANT SELECT, INSERT ON "platform_audit_logs" TO acrms_app;

-- ---------------------------------------------------------------- tenant_invites (tenant-owned)
ALTER TABLE "tenant_invites" ADD CONSTRAINT "tenant_invites_email_lowercase_check" CHECK ("email" = lower("email"));
ALTER TABLE "tenant_invites" ADD CONSTRAINT "tenant_invites_expiry_check" CHECK ("expiresAt" > "createdAt");

ALTER TABLE "tenant_invites" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tenant_invites" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "tenant_invites" FOR ALL
  USING ("tenantId" = app_current_tenant())
  WITH CHECK ("tenantId" = app_current_tenant());
-- Invites are never deleted: they end with usedAt or revokedAt.
GRANT SELECT, INSERT, UPDATE ON "tenant_invites" TO acrms_app;

-- ---------------------------------------------------------------- platform tenant list
-- RLS limits acrms_app to the tenant in app.tenant_id, so the platform's cross-tenant LIST goes
-- through this SECURITY DEFINER function (runs as the owner), like resolve_tenant_by_slug.
-- Everything else the platform does to one tenant (read, update, suspend, provision) sets
-- app.tenant_id to that tenant and goes through the normal RLS path.
CREATE FUNCTION platform_list_tenants(p_search text, p_status text, p_limit int, p_offset int)
  RETURNS TABLE (
    id uuid, name text, "legalName" text, slug text, status text,
    "planId" uuid, "planCode" text, "planName" text,
    "createdAt" timestamptz, "userCount" bigint, "totalCount" bigint
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT t."id", t."name", t."legalName", t."slug", t."status"::text,
           t."planId", p."code", p."name",
           t."createdAt",
           (SELECT count(*) FROM "users" u WHERE u."tenantId" = t."id" AND u."deletedAt" IS NULL),
           count(*) OVER ()
    FROM "tenants" t
    LEFT JOIN "plans" p ON p."id" = t."planId"
    WHERE t."deletedAt" IS NULL
      AND (p_status IS NULL OR t."status"::text = p_status)
      AND (p_search IS NULL OR p_search = ''
           OR t."name" ILIKE '%' || p_search || '%'
           OR t."legalName" ILIKE '%' || p_search || '%'
           OR t."slug" ILIKE '%' || p_search || '%')
    ORDER BY t."createdAt" DESC, t."id"
    LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
    OFFSET greatest(coalesce(p_offset, 0), 0)
  $$;
REVOKE ALL ON FUNCTION platform_list_tenants(text, text, int, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_list_tenants(text, text, int, int) TO acrms_app;
