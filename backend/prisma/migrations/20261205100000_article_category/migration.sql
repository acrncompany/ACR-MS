-- People > CA / CMA: the former "articles" are CA; CMA uses the same table and profile.
CREATE TYPE "ArticleCategory" AS ENUM ('CA', 'CMA');
ALTER TABLE "articles" ADD COLUMN "category" "ArticleCategory" NOT NULL DEFAULT 'CA';
CREATE INDEX "articles_tenantId_category_idx" ON "articles"("tenantId", "category");
