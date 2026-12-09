-- CreateEnum
CREATE TYPE "MarketScope" AS ENUM ('ARAB_REMOTE', 'GLOBAL_REMOTE', 'LOCAL');

-- AlterTable
ALTER TABLE "UserPreference"
ADD COLUMN "targetMarkets" "MarketScope"[] NOT NULL DEFAULT ARRAY[]::"MarketScope"[],
ADD COLUMN "targetCountry" TEXT;

