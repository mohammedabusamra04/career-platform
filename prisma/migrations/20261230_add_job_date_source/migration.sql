-- CreateEnum
CREATE TYPE "JobDateSource" AS ENUM ('PUBLISHED', 'SCRAPED');

-- AlterTable
ALTER TABLE "Job"
ADD COLUMN "dateSource" "JobDateSource" NOT NULL DEFAULT 'SCRAPED';

-- Backfill provenance: rows where publishedAt is more than 5 minutes before scrapedAt are PUBLISHED
UPDATE "Job"
SET "dateSource" = 'PUBLISHED'
WHERE "publishedAt" < ("scrapedAt" - INTERVAL '5 minutes');

