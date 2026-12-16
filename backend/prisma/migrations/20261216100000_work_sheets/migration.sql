-- CreateTable
CREATE TABLE "work_sheet_history" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenantId" UUID NOT NULL,
    "workSheetId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "userName" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "fromStage" TEXT,
    "toStage" TEXT,
    "comment" TEXT NOT NULL DEFAULT '',
    "changes" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_sheet_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_sheet_works" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenantId" UUID NOT NULL,
    "workSheetId" UUID NOT NULL,
    "workId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,

    CONSTRAINT "work_sheet_works_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_sheets" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenantId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "clientId" UUID NOT NULL,
    "agentId" UUID,
    "receivedDate" DATE,
    "assignDate" DATE,
    "targetDate" DATE,
    "mobile" TEXT NOT NULL DEFAULT '',
    "others" TEXT NOT NULL DEFAULT '',
    "contacts" JSONB NOT NULL DEFAULT '[]',
    "requirements" JSONB NOT NULL DEFAULT '[]',
    "pendingBills" JSONB NOT NULL DEFAULT '[]',
    "documents" JSONB NOT NULL DEFAULT '[]',
    "returned" JSONB NOT NULL DEFAULT '[]',
    "assignedById" UUID,
    "assignedOpsId" UUID,
    "assignedTlId" UUID,
    "assignedTmId" UUID,
    "filing" JSONB NOT NULL DEFAULT '{}',
    "tax" JSONB NOT NULL DEFAULT '{}',
    "taxAmount" DECIMAL(14,2),
    "completion" JSONB NOT NULL DEFAULT '{}',
    "officeApproval" JSONB NOT NULL DEFAULT '{}',
    "delivery" JSONB NOT NULL DEFAULT '{}',
    "invoiceAmount" DECIMAL(14,2),
    "receiptAmount" DECIMAL(14,2),
    "reworkCount" INTEGER NOT NULL DEFAULT 0,
    "closedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedBy" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "work_sheets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "work_sheet_history_tenantId_idx" ON "work_sheet_history"("tenantId");

-- CreateIndex
CREATE INDEX "work_sheet_history_tenantId_workSheetId_createdAt_idx" ON "work_sheet_history"("tenantId", "workSheetId", "createdAt");

-- CreateIndex
CREATE INDEX "work_sheet_history_tenantId_userId_idx" ON "work_sheet_history"("tenantId", "userId");

-- CreateIndex
CREATE INDEX "work_sheet_works_tenantId_idx" ON "work_sheet_works"("tenantId");

-- CreateIndex
CREATE INDEX "work_sheet_works_tenantId_workId_idx" ON "work_sheet_works"("tenantId", "workId");

-- CreateIndex
CREATE UNIQUE INDEX "work_sheet_works_tenantId_workSheetId_workId_key" ON "work_sheet_works"("tenantId", "workSheetId", "workId");

-- CreateIndex
CREATE INDEX "work_sheets_tenantId_idx" ON "work_sheets"("tenantId");

-- CreateIndex
CREATE INDEX "work_sheets_tenantId_branchId_idx" ON "work_sheets"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "work_sheets_tenantId_clientId_idx" ON "work_sheets"("tenantId", "clientId");

-- CreateIndex
CREATE INDEX "work_sheets_tenantId_agentId_idx" ON "work_sheets"("tenantId", "agentId");

-- CreateIndex
CREATE INDEX "work_sheets_tenantId_stage_idx" ON "work_sheets"("tenantId", "stage");

-- CreateIndex
CREATE INDEX "work_sheets_tenantId_createdBy_idx" ON "work_sheets"("tenantId", "createdBy");

-- CreateIndex
CREATE INDEX "work_sheets_tenantId_assignedById_idx" ON "work_sheets"("tenantId", "assignedById");

-- CreateIndex
CREATE INDEX "work_sheets_tenantId_assignedOpsId_idx" ON "work_sheets"("tenantId", "assignedOpsId");

-- CreateIndex
CREATE INDEX "work_sheets_tenantId_assignedTlId_idx" ON "work_sheets"("tenantId", "assignedTlId");

-- CreateIndex
CREATE INDEX "work_sheets_tenantId_assignedTmId_idx" ON "work_sheets"("tenantId", "assignedTmId");

-- CreateIndex
CREATE UNIQUE INDEX "work_sheets_tenantId_id_key" ON "work_sheets"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "work_sheets_tenantId_code_key" ON "work_sheets"("tenantId", "code");

-- AddForeignKey
ALTER TABLE "work_sheet_history" ADD CONSTRAINT "work_sheet_history_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "work_sheet_history" ADD CONSTRAINT "work_sheet_history_tenantId_workSheetId_fkey" FOREIGN KEY ("tenantId", "workSheetId") REFERENCES "work_sheets"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "work_sheet_history" ADD CONSTRAINT "work_sheet_history_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "users"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "work_sheet_works" ADD CONSTRAINT "work_sheet_works_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "work_sheet_works" ADD CONSTRAINT "work_sheet_works_tenantId_workSheetId_fkey" FOREIGN KEY ("tenantId", "workSheetId") REFERENCES "work_sheets"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "work_sheet_works" ADD CONSTRAINT "work_sheet_works_tenantId_workId_fkey" FOREIGN KEY ("tenantId", "workId") REFERENCES "compliance_laws"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "work_sheets" ADD CONSTRAINT "work_sheets_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "work_sheets" ADD CONSTRAINT "work_sheets_tenantId_branchId_fkey" FOREIGN KEY ("tenantId", "branchId") REFERENCES "branches"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "work_sheets" ADD CONSTRAINT "work_sheets_tenantId_clientId_fkey" FOREIGN KEY ("tenantId", "clientId") REFERENCES "clients"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "work_sheets" ADD CONSTRAINT "work_sheets_tenantId_agentId_fkey" FOREIGN KEY ("tenantId", "agentId") REFERENCES "agents"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "work_sheets" ADD CONSTRAINT "work_sheets_tenantId_createdBy_fkey" FOREIGN KEY ("tenantId", "createdBy") REFERENCES "users"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "work_sheets" ADD CONSTRAINT "work_sheets_tenantId_assignedById_fkey" FOREIGN KEY ("tenantId", "assignedById") REFERENCES "users"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "work_sheets" ADD CONSTRAINT "work_sheets_tenantId_assignedOpsId_fkey" FOREIGN KEY ("tenantId", "assignedOpsId") REFERENCES "users"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "work_sheets" ADD CONSTRAINT "work_sheets_tenantId_assignedTlId_fkey" FOREIGN KEY ("tenantId", "assignedTlId") REFERENCES "users"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "work_sheets" ADD CONSTRAINT "work_sheets_tenantId_assignedTmId_fkey" FOREIGN KEY ("tenantId", "assignedTmId") REFERENCES "users"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- =====================================================================================
-- Hand-written part: CHECKs, permanent Work No., append-only history, RLS, grants.
-- =====================================================================================

-- Work No.: same shape as the other permanent codes (optional prefix, then digits).
ALTER TABLE "work_sheets" ADD CONSTRAINT "work_sheets_code_format_check"
  CHECK ("code" ~ '^[A-Z0-9_-]{0,11}[0-9]+$');
ALTER TABLE "work_sheets" ADD CONSTRAINT "work_sheets_stage_check" CHECK (length("stage") > 0);
ALTER TABLE "work_sheets" ADD CONSTRAINT "work_sheets_rework_check" CHECK ("reworkCount" >= 0);
ALTER TABLE "work_sheets" ADD CONSTRAINT "work_sheets_amounts_check"
  CHECK (("taxAmount" IS NULL OR "taxAmount" >= 0)
     AND ("invoiceAmount" IS NULL OR "invoiceAmount" >= 0)
     AND ("receiptAmount" IS NULL OR "receiptAmount" >= 0));
ALTER TABLE "work_sheet_history" ADD CONSTRAINT "work_sheet_history_kind_check"
  CHECK ("kind" IN ('create', 'edit', 'action', 'reassign', 'retarget', 'credential'));

CREATE FUNCTION forbid_work_sheet_code_change() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
  BEGIN
    IF NEW."code" IS DISTINCT FROM OLD."code" THEN
      RAISE EXCEPTION 'work sheet number is permanent and cannot be changed';
    END IF;
    RETURN NEW;
  END
  $$;
CREATE TRIGGER work_sheets_code_immutable BEFORE UPDATE ON "work_sheets"
  FOR EACH ROW EXECUTE FUNCTION forbid_work_sheet_code_change();

-- History is append-only: corrections are new entries.
CREATE FUNCTION work_sheet_history_block_change() RETURNS trigger
  LANGUAGE plpgsql
  AS $$ BEGIN RAISE EXCEPTION 'work_sheet_history is append-only (% blocked)', TG_OP; END $$;
CREATE TRIGGER work_sheet_history_no_update_delete BEFORE UPDATE OR DELETE ON "work_sheet_history"
  FOR EACH ROW EXECUTE FUNCTION work_sheet_history_block_change();
CREATE TRIGGER work_sheet_history_no_truncate BEFORE TRUNCATE ON "work_sheet_history"
  FOR EACH STATEMENT EXECUTE FUNCTION work_sheet_history_block_change();

-- Row-level security
ALTER TABLE "work_sheets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "work_sheets" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "work_sheets" FOR ALL
  USING ("tenantId" = app_current_tenant())
  WITH CHECK ("tenantId" = app_current_tenant());

ALTER TABLE "work_sheet_works" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "work_sheet_works" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "work_sheet_works" FOR ALL
  USING ("tenantId" = app_current_tenant())
  WITH CHECK ("tenantId" = app_current_tenant());

ALTER TABLE "work_sheet_history" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "work_sheet_history" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "work_sheet_history" FOR ALL
  USING ("tenantId" = app_current_tenant())
  WITH CHECK ("tenantId" = app_current_tenant());

-- Work sheets are never hard-deleted; the works join table is; history is insert-only.
GRANT SELECT, INSERT, UPDATE ON "work_sheets" TO acrms_app;
GRANT SELECT, INSERT, DELETE ON "work_sheet_works" TO acrms_app;
GRANT SELECT, INSERT ON "work_sheet_history" TO acrms_app;
