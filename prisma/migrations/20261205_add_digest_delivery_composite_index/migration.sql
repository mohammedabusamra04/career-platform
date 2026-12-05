-- CreateIndex
CREATE INDEX IF NOT EXISTS "DigestDelivery_slotId_status_id_idx" ON "DigestDelivery"("slotId", "status", "id");

