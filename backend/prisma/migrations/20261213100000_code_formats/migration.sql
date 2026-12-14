-- CreateTable
CREATE TABLE "code_formats" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenantId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "digits" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "code_formats_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "code_formats_tenantId_idx" ON "code_formats"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "code_formats_tenantId_kind_key" ON "code_formats"("tenantId", "kind");

-- AddForeignKey
ALTER TABLE "code_formats" ADD CONSTRAINT "code_formats_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- =====================================================================================
-- Hand-written part: CHECKs, relaxed code CHECKs, row-level security, grants.
-- =====================================================================================

-- A prefix is capital letters, digits, "_" or "-" (at most 10; it may be empty only for
-- "hrPerson", where empty = the tenant's own prefix, which the application enforces).
ALTER TABLE "code_formats" ADD CONSTRAINT "code_formats_prefix_check"
  CHECK ("prefix" ~ '^[A-Z0-9_-]{0,10}$');
ALTER TABLE "code_formats" ADD CONSTRAINT "code_formats_digits_check"
  CHECK ("digits" BETWEEN 1 AND 8);
ALTER TABLE "code_formats" ADD CONSTRAINT "code_formats_kind_check"
  CHECK ("kind" IN ('employee', 'client', 'organisationType', 'work',
                    'hrDepartment', 'hrDesignation', 'hrPerson'));

-- The per-table code CHECKs hard-coded the default prefixes. With editable formats the prefix is
-- the tenant's choice, so they now only require "prefix + number". Codes already issued still pass.
ALTER TABLE "users" DROP CONSTRAINT "users_employeeCode_format_check";
ALTER TABLE "users" ADD CONSTRAINT "users_employeeCode_format_check"
  CHECK ("employeeCode" ~ '^[A-Z0-9_-]{0,10}[0-9]+$');
ALTER TABLE "clients" DROP CONSTRAINT "clients_clientCode_format_check";
ALTER TABLE "clients" ADD CONSTRAINT "clients_clientCode_format_check"
  CHECK ("clientCode" ~ '^[A-Z0-9_-]{0,10}[0-9]+$');
ALTER TABLE "organisation_types" DROP CONSTRAINT "organisation_types_code_format_check";
ALTER TABLE "organisation_types" ADD CONSTRAINT "organisation_types_code_format_check"
  CHECK ("code" ~ '^[A-Z0-9_-]{0,10}[0-9]+$');
ALTER TABLE "compliance_laws" DROP CONSTRAINT "compliance_laws_code_format_check";
ALTER TABLE "compliance_laws" ADD CONSTRAINT "compliance_laws_code_format_check"
  CHECK ("code" ~ '^[A-Z0-9_-]{0,10}[0-9]+$');
ALTER TABLE "departments" DROP CONSTRAINT "departments_code_format_check";
ALTER TABLE "departments" ADD CONSTRAINT "departments_code_format_check"
  CHECK ("code" ~ '^[A-Z0-9_-]{0,10}[0-9]+$');
ALTER TABLE "designations" DROP CONSTRAINT "designations_code_format_check";
ALTER TABLE "designations" ADD CONSTRAINT "designations_code_format_check"
  CHECK ("code" ~ '^[A-Z0-9_-]{0,10}[0-9]+$');
ALTER TABLE "employees" DROP CONSTRAINT "employees_code_format_check";
ALTER TABLE "employees" ADD CONSTRAINT "employees_code_format_check"
  CHECK ("code" ~ '^[A-Z0-9_-]{0,10}[0-9]+$');
ALTER TABLE "articles" DROP CONSTRAINT "articles_code_format_check";
ALTER TABLE "articles" ADD CONSTRAINT "articles_code_format_check"
  CHECK ("code" ~ '^[A-Z0-9_-]{0,10}[0-9]+$');

-- Row-level security and privileges (reset = DELETE of the tenant's row).
ALTER TABLE "code_formats" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "code_formats" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "code_formats" FOR ALL
  USING ("tenantId" = app_current_tenant())
  WITH CHECK ("tenantId" = app_current_tenant());
GRANT SELECT, INSERT, UPDATE, DELETE ON "code_formats" TO acrms_app;
