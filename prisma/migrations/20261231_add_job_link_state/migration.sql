-- CreateEnum
CREATE TYPE "JobLinkStatus" AS ENUM ('LIVE', 'DEAD', 'UNVERIFIED');

-- AlterTable
ALTER TABLE "Job"
ADD COLUMN "linkStatus" "JobLinkStatus" NOT NULL DEFAULT 'UNVERIFIED',
ADD COLUMN "linkCheckedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Job_status_linkCheckedAt_idx" ON "Job"("status", "linkCheckedAt");

