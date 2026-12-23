-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "dedupe_key" TEXT;

-- AlterTable
ALTER TABLE "payment_transactions" ADD COLUMN     "money_received" BOOLEAN;

-- AlterTable
ALTER TABLE "raffle_entries" ADD COLUMN     "eligible" BOOLEAN;

-- AlterTable
ALTER TABLE "raffles" ADD COLUMN     "automation_paused_at" TIMESTAMPTZ(6),
ADD COLUMN     "cancel_reason" TEXT,
ADD COLUMN     "canceled_at" TIMESTAMPTZ(6),
ADD COLUMN     "claim_days" INTEGER,
ADD COLUMN     "extra_costs" DOUBLE PRECISION,
ADD COLUMN     "min_tickets" INTEGER,
ADD COLUMN     "pause_reason" TEXT,
ADD COLUMN     "postpone_days" INTEGER,
ADD COLUMN     "postponed_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "prize_cost" DOUBLE PRECISION,
ADD COLUMN     "review_hours" INTEGER;

-- AlterTable
ALTER TABLE "winners" ADD COLUMN     "accepted_at" TIMESTAMPTZ(6),
ADD COLUMN     "claim_deadline" TIMESTAMPTZ(6),
ADD COLUMN     "draw_order" INTEGER,
ADD COLUMN     "forfeit_detail" TEXT,
ADD COLUMN     "forfeit_reason" TEXT,
ADD COLUMN     "forfeited_at" TIMESTAMPTZ(6),
ADD COLUMN     "replaces_id" UUID;

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "transaction_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "raffle_id" UUID,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "bank_name" TEXT,
    "account_type" TEXT,
    "account_number_enc" TEXT,
    "account_last4" TEXT,
    "transfer_reference" TEXT,
    "receipt_url" TEXT,
    "dismiss_reason" TEXT,
    "processed_by" UUID,
    "reminders_sent" INTEGER NOT NULL DEFAULT 0,
    "ready_at" TIMESTAMPTZ(6),
    "paid_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_outbox" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "to_email" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body_text" TEXT NOT NULL,
    "body_html" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT,
    "sent_at" TIMESTAMPTZ(6),
    "dedupe_key" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "worker_status" (
    "id" TEXT NOT NULL DEFAULT 'main',
    "heartbeat_at" TIMESTAMPTZ(6) NOT NULL,
    "last_errors" JSONB,

    CONSTRAINT "worker_status_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "refunds_transaction_id_key" ON "refunds"("transaction_id");

-- CreateIndex
CREATE INDEX "refunds_status_idx" ON "refunds"("status");

-- CreateIndex
CREATE INDEX "refunds_user_id_idx" ON "refunds"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "email_outbox_dedupe_key_key" ON "email_outbox"("dedupe_key");

-- CreateIndex
CREATE INDEX "email_outbox_status_next_attempt_at_idx" ON "email_outbox"("status", "next_attempt_at");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_user_id_dedupe_key_key" ON "notifications"("user_id", "dedupe_key");

-- CreateIndex
CREATE UNIQUE INDEX "winners_replaces_id_key" ON "winners"("replaces_id");

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "payment_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_raffle_id_fkey" FOREIGN KEY ("raffle_id") REFERENCES "raffles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Restricciones de valores
ALTER TABLE "raffles" DROP CONSTRAINT "raffles_status_check";
ALTER TABLE "raffles" ADD CONSTRAINT "raffles_status_check" CHECK ("status" IN ('draft', 'active', 'verifying', 'closed', 'drawn', 'completed', 'canceled'));
ALTER TABLE "raffles" ADD CONSTRAINT "raffles_min_tickets_check" CHECK ("min_tickets" IS NULL OR "min_tickets" > 0);
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_status_check" CHECK ("status" IN ('requested', 'ready', 'paid', 'dismissed'));
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_amount_check" CHECK ("amount" > 0);
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_status_check" CHECK ("status" IN ('pending', 'sent', 'failed'));

-- backfill
UPDATE "winners" SET "draw_order" = "prize_position" WHERE "draw_order" IS NULL;

UPDATE "raffle_entries" AS e
SET "eligible" = CASE r."entry_mode"
  WHEN 'subscribers_only' THEN e."entry_source" = 'subscription'
  WHEN 'tickets_only' THEN e."entry_source" = 'manual_purchase'
  ELSE TRUE
END
FROM "raffles" AS r
WHERE r."id" = e."raffle_id" AND r."status" IN ('closed', 'drawn', 'completed') AND e."eligible" IS NULL;
