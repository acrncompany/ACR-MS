-- A staff login may be linked to ONE People person: an employee (users.employeeId) OR a CA/CMA
-- article (users.articleId), never both. At most one live login per article.
BEGIN;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "articleId" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "users_tenantId_articleId_key" ON "users"("tenantId", "articleId") WHERE ("deletedAt" IS NULL);

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_tenantId_articleId_fkey" FOREIGN KEY ("tenantId", "articleId") REFERENCES "articles"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- One person per login at most.
ALTER TABLE "users" ADD CONSTRAINT "users_one_person_check" CHECK (num_nonnulls("employeeId", "articleId") <= 1);

COMMIT;
