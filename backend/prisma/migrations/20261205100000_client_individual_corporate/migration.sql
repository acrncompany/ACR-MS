-- Clients are INDIVIDUAL or CORPORATE. The shared master stays in "clients" (code, branch, name,
-- contact, PAN, laws, credentials); what only one kind has moves to its own table.
-- "Previous auditor" and the assigned team are removed.
CREATE TYPE "ClientType" AS ENUM ('INDIVIDUAL', 'CORPORATE');

ALTER TABLE "clients" ADD COLUMN "clientType" "ClientType" NOT NULL DEFAULT 'CORPORATE';
ALTER TABLE "clients" ALTER COLUMN "clientType" DROP DEFAULT;

CREATE TABLE "corporate_clients" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenantId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "organisationTypeId" UUID NOT NULL,
    "gstin" TEXT,
    "cinFrn" TEXT,
    "incorporationDate" DATE,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedBy" UUID,
    CONSTRAINT "corporate_clients_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "individual_clients" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenantId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "dateOfBirth" DATE,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedBy" UUID,
    CONSTRAINT "individual_clients_pkey" PRIMARY KEY ("id")
);

-- Every existing client is corporate: copy its corporate fields before dropping the columns.
INSERT INTO "corporate_clients"
  ("tenantId", "clientId", "organisationTypeId", "gstin", "cinFrn", "incorporationDate", "createdBy", "updatedBy")
SELECT "tenantId", "id", "organisationTypeId", "gstin", "cinFrn", "incorporationDate", "createdBy", "updatedBy"
FROM "clients";

ALTER TABLE "clients" DROP CONSTRAINT "clients_gstin_format_check";
ALTER TABLE "clients"
  DROP COLUMN "organisationTypeId",
  DROP COLUMN "gstin",
  DROP COLUMN "cinFrn",
  DROP COLUMN "incorporationDate",
  DROP COLUMN "previousAuditor";

DROP TABLE "client_team";

CREATE INDEX "clients_tenantId_clientType_idx" ON "clients"("tenantId", "clientType");

CREATE INDEX "corporate_clients_tenantId_idx" ON "corporate_clients"("tenantId");
CREATE INDEX "corporate_clients_tenantId_organisationTypeId_idx" ON "corporate_clients"("tenantId", "organisationTypeId");
CREATE UNIQUE INDEX "corporate_clients_tenantId_id_key" ON "corporate_clients"("tenantId", "id");
CREATE UNIQUE INDEX "corporate_clients_tenantId_clientId_key" ON "corporate_clients"("tenantId", "clientId");
CREATE INDEX "individual_clients_tenantId_idx" ON "individual_clients"("tenantId");
CREATE UNIQUE INDEX "individual_clients_tenantId_id_key" ON "individual_clients"("tenantId", "id");
CREATE UNIQUE INDEX "individual_clients_tenantId_clientId_key" ON "individual_clients"("tenantId", "clientId");

ALTER TABLE "corporate_clients" ADD CONSTRAINT "corporate_clients_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "corporate_clients" ADD CONSTRAINT "corporate_clients_tenantId_clientId_fkey" FOREIGN KEY ("tenantId", "clientId") REFERENCES "clients"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "corporate_clients" ADD CONSTRAINT "corporate_clients_tenantId_organisationTypeId_fkey" FOREIGN KEY ("tenantId", "organisationTypeId") REFERENCES "organisation_types"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "individual_clients" ADD CONSTRAINT "individual_clients_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "individual_clients" ADD CONSTRAINT "individual_clients_tenantId_clientId_fkey" FOREIGN KEY ("tenantId", "clientId") REFERENCES "clients"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "corporate_clients" ADD CONSTRAINT "corporate_clients_gstin_format_check"
  CHECK ("gstin" IS NULL OR "gstin" ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$');

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['corporate_clients', 'individual_clients'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I FOR ALL
         USING ("tenantId" = app_current_tenant())
         WITH CHECK ("tenantId" = app_current_tenant())', t);
  END LOOP;
END
$$;

-- Detail rows follow their client: never hard-deleted.
GRANT SELECT, INSERT, UPDATE ON "corporate_clients", "individual_clients" TO acrms_app;
