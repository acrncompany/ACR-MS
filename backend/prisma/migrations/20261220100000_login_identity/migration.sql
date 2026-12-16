-- Login identity: Firm ID (tenants.firmCode) + username (users.username) + password.
--   * tenants.slug is dropped; tenants.firmCode (A-Z/0-9, 3-12, upper case, unique, permanent)
--     is what users type as "Firm ID". The People code prefix is its own setting
--     (tenants.employeeCodePrefix), never derived from the firm code.
--   * users.username (trimmed, lower case, unique per tenant among non-deleted users) replaces the
--     email as the sign-in name; email becomes optional contact data.
--   * users.employeeId optionally links a login to ONE People employee (default username = that
--     employee's code in lower case). The separate staff code series (users.employeeCode, EMP-)
--     is removed.

-- ------------------------------------------------------------ functions that read the slug
DROP FUNCTION resolve_tenant_by_slug(text);
DROP FUNCTION platform_slug_taken(text);
DROP FUNCTION platform_list_tenants(text, text, int, int);

-- ------------------------------------------------------------ tenants: firmCode + prefix
ALTER TABLE "tenants" ADD COLUMN "employeeCodePrefix" TEXT NOT NULL DEFAULT 'ACR',
                      ADD COLUMN "firmCode" TEXT;
-- Existing tenants: the slug without punctuation, upper case. The People prefix keeps what the
-- slug produced before (tenantCodePrefix), so codes issued later continue the same series.
-- (rpad pads only short values: it would cut longer ones.)
UPDATE "tenants" SET
  "firmCode" = CASE WHEN char_length(c) >= 3 THEN left(c, 12) ELSE rpad(c, 3, 'X') END,
  "employeeCodePrefix" = CASE WHEN char_length(c) >= 2 THEN left(c, 10) ELSE rpad(c, 2, 'X') END
FROM (SELECT "id" AS tid, upper(regexp_replace("slug", '[^a-zA-Z0-9]', '', 'g')) AS c FROM "tenants") s
WHERE "tenants"."id" = s.tid;
ALTER TABLE "tenants" ALTER COLUMN "firmCode" SET NOT NULL;

-- DropIndex
DROP INDEX "tenants_slug_key";
ALTER TABLE "tenants" DROP COLUMN "slug";

-- CreateIndex
CREATE UNIQUE INDEX "tenants_firmCode_key" ON "tenants"("firmCode");

ALTER TABLE "tenants" ADD CONSTRAINT "tenants_firmCode_check" CHECK ("firmCode" ~ '^[A-Z0-9]{3,12}$');
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_employeeCodePrefix_check"
  CHECK ("employeeCodePrefix" ~ '^[A-Z0-9]{2,10}$');

CREATE FUNCTION forbid_firm_code_change() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
  BEGIN
    IF NEW."firmCode" IS DISTINCT FROM OLD."firmCode" THEN
      RAISE EXCEPTION 'firmCode is permanent and cannot be changed';
    END IF;
    RETURN NEW;
  END
  $$;
CREATE TRIGGER tenants_firm_code_immutable BEFORE UPDATE ON "tenants"
  FOR EACH ROW EXECUTE FUNCTION forbid_firm_code_change();

-- ------------------------------------------------------------ users: username, employee link
ALTER TABLE "users" ADD COLUMN "username" TEXT,
                    ADD COLUMN "employeeId" UUID,
                    ALTER COLUMN "email" DROP NOT NULL;
-- Existing logins keep signing in with their former staff code as username (emp-0001).
UPDATE "users" SET "username" = lower(btrim("employeeCode"));
ALTER TABLE "users" ALTER COLUMN "username" SET NOT NULL;

DROP TRIGGER users_code_immutable ON "users";
DROP FUNCTION forbid_employee_code_change();
-- DropIndex
DROP INDEX "users_tenantId_employeeCode_key";
ALTER TABLE "users" DROP COLUMN "employeeCode";

-- CreateIndex
CREATE UNIQUE INDEX "users_tenantId_username_key" ON "users"("tenantId", "username") WHERE ("deletedAt" IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "users_tenantId_employeeId_key" ON "users"("tenantId", "employeeId") WHERE ("deletedAt" IS NULL);

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "employees"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "users" ADD CONSTRAINT "users_username_check"
  CHECK ("username" = lower(btrim("username")) AND "username" ~ '^[a-z0-9._@-]{3,64}$');

-- ------------------------------------------------------------ the staff code series is gone
DELETE FROM "code_formats" WHERE "kind" = 'employee';
DELETE FROM "code_sequences" WHERE "kind" = 'employee';
ALTER TABLE "code_formats" DROP CONSTRAINT "code_formats_kind_check";
ALTER TABLE "code_formats" ADD CONSTRAINT "code_formats_kind_check"
  CHECK ("kind" IN ('client', 'organisationType', 'work',
                    'hrDepartment', 'hrDesignation', 'hrPerson', 'worksheet', 'agent'));

-- ------------------------------------------------------------ lookups by firm code
-- Sign-in: the firm behind a Firm ID (any case), before a tenant context exists.
CREATE FUNCTION resolve_tenant_by_firm_code(p_code text)
  RETURNS TABLE (id uuid, name text, "firmCode" text, status "TenantStatus", "trialEndsAt" timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT t."id", t."name", t."firmCode", t."status", t."trialEndsAt"
    FROM "tenants" t
    WHERE t."firmCode" = upper(btrim(p_code)) AND t."deletedAt" IS NULL
  $$;
REVOKE ALL ON FUNCTION resolve_tenant_by_firm_code(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resolve_tenant_by_firm_code(text) TO acrms_app;

-- True when any tenant row (deleted ones too: the unique index covers them) has this firm code.
CREATE FUNCTION platform_firm_code_taken(p_code text)
  RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ SELECT EXISTS (SELECT 1 FROM "tenants" WHERE "firmCode" = upper(btrim(p_code))) $$;
REVOKE ALL ON FUNCTION platform_firm_code_taken(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_firm_code_taken(text) TO acrms_app;

-- Same as before, with firmCode in place of slug.
CREATE FUNCTION platform_list_tenants(p_search text, p_status text, p_limit int, p_offset int)
  RETURNS TABLE (
    id uuid, name text, "legalName" text, "firmCode" text, status text,
    "planId" uuid, "planCode" text, "planName" text,
    "createdAt" timestamptz, "userCount" bigint, "totalCount" bigint
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT t."id", t."name", t."legalName", t."firmCode", t."status"::text,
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
           OR t."firmCode" ILIKE '%' || p_search || '%')
    ORDER BY t."createdAt" DESC, t."id"
    LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
    OFFSET greatest(coalesce(p_offset, 0), 0)
  $$;
REVOKE ALL ON FUNCTION platform_list_tenants(text, text, int, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_list_tenants(text, text, int, int) TO acrms_app;
