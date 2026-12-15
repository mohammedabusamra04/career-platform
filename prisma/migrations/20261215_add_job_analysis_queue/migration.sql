-- CreateEnum
CREATE TYPE "JobAnalysisStatus" AS ENUM ('PENDING', 'PROCESSING', 'READY', 'FAILED');

-- AlterTable
ALTER TABLE "Job"
ADD COLUMN "analysisStatus" "JobAnalysisStatus" NOT NULL DEFAULT 'READY',
ADD COLUMN "analysisAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "lastAnalysisError" TEXT,
ADD COLUMN "enrichedAt" TIMESTAMP(3),
ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "Job_analysisStatus_createdAt_idx" ON "Job"("analysisStatus", "createdAt");

