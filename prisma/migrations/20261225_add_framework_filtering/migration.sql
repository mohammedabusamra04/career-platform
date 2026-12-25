-- AlterTable
ALTER TABLE "UserPreference"
ADD COLUMN "frameworks" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "frameworkFilterMode" TEXT NOT NULL DEFAULT 'BOOST';

