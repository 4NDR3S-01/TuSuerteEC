-- La compra se registra antes de mostrar la cuenta de cobro
ALTER TABLE "payment_transactions" ADD COLUMN "expires_at" TIMESTAMPTZ(6);
ALTER TABLE "payment_transactions" ADD COLUMN "submitted_at" TIMESTAMPTZ(6);
ALTER TABLE "payment_transactions" ADD COLUMN "is_late" BOOLEAN NOT NULL DEFAULT false;
UPDATE "payment_transactions" SET "submitted_at" = "created_at";
ALTER TABLE "payment_transactions" DROP CONSTRAINT "payment_transactions_status_check";
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_status_check" CHECK ("status" IN ('awaiting', 'pending', 'approved', 'rejected', 'completed', 'expired', 'canceled'));
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_awaiting_check" CHECK ("status" <> 'awaiting' OR "expires_at" IS NOT NULL);
CREATE INDEX "payment_transactions_awaiting_idx" ON "payment_transactions" ("expires_at") WHERE "status" = 'awaiting';
