-- CreateTable
CREATE TABLE "agents" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "agents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agents_tenantId_idx" ON "agents"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "agents_tenantId_id_key" ON "agents"("tenantId", "id");

-- CreateIndex (NOT partial: a code stays reserved even after a soft delete)
CREATE UNIQUE INDEX "agents_tenantId_code_key" ON "agents"("tenantId", "code");

-- AddForeignKey
ALTER TABLE "agents" ADD CONSTRAINT "agents_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- =====================================================================================
-- Hand-written part: code kind, CHECK, permanent-code trigger, RLS, grants.
-- =====================================================================================

-- Agents get their own configurable code kind (AGT-0001...).
ALTER TABLE "code_formats" DROP CONSTRAINT "code_formats_kind_check";
ALTER TABLE "code_formats" ADD CONSTRAINT "code_formats_kind_check"
  CHECK ("kind" IN ('employee', 'client', 'organisationType', 'work',
                    'hrDepartment', 'hrDesignation', 'hrPerson', 'worksheet', 'agent'));

-- Same shape as the other permanent codes: optional prefix, then digits.
ALTER TABLE "agents" ADD CONSTRAINT "agents_code_format_check"
  CHECK ("code" ~ '^[A-Z0-9_-]{0,11}[0-9]+$');

CREATE FUNCTION forbid_agent_code_change() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
  BEGIN
    IF NEW."code" IS DISTINCT FROM OLD."code" THEN
      RAISE EXCEPTION 'agent code is permanent and cannot be changed';
    END IF;
    RETURN NEW;
  END
  $$;
CREATE TRIGGER agents_code_immutable BEFORE UPDATE ON "agents"
  FOR EACH ROW EXECUTE FUNCTION forbid_agent_code_change();

-- Row-level security
ALTER TABLE "agents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "agents" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "agents" FOR ALL
  USING ("tenantId" = app_current_tenant())
  WITH CHECK ("tenantId" = app_current_tenant());

-- Agents are never hard-deleted.
GRANT SELECT, INSERT, UPDATE ON "agents" TO acrms_app;
