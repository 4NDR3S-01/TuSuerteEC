-- DropForeignKey
ALTER TABLE "subscriptions" DROP CONSTRAINT "subscriptions_user_id_fkey";

-- DropForeignKey
ALTER TABLE "subscriptions" DROP CONSTRAINT "subscriptions_plan_id_fkey";

-- DropForeignKey
ALTER TABLE "raffle_entries" DROP CONSTRAINT "raffle_entries_raffle_id_fkey";

-- DropForeignKey
ALTER TABLE "raffle_entries" DROP CONSTRAINT "raffle_entries_user_id_fkey";

-- DropForeignKey
ALTER TABLE "raffle_entries" DROP CONSTRAINT "raffle_entries_subscription_id_fkey";

-- DropForeignKey
ALTER TABLE "raffle_entries" DROP CONSTRAINT "raffle_entries_payment_transaction_id_fkey";

-- DropForeignKey
ALTER TABLE "winners" DROP CONSTRAINT "winners_raffle_id_fkey";

-- DropForeignKey
ALTER TABLE "winners" DROP CONSTRAINT "winners_user_id_fkey";

-- DropForeignKey
ALTER TABLE "winners" DROP CONSTRAINT "winners_entry_id_fkey";

-- DropForeignKey
ALTER TABLE "payment_transactions" DROP CONSTRAINT "payment_transactions_user_id_fkey";

-- DropForeignKey
ALTER TABLE "payment_transactions" DROP CONSTRAINT "payment_transactions_reviewed_by_fkey";

-- DropForeignKey
ALTER TABLE "payment_transactions" DROP CONSTRAINT "payment_transactions_raffle_id_fkey";

-- DropForeignKey
ALTER TABLE "payment_transactions" DROP CONSTRAINT "payment_transactions_subscription_id_fkey";

-- DropForeignKey
ALTER TABLE "payment_transactions" DROP CONSTRAINT "payment_transactions_discount_code_id_fkey";

-- DropForeignKey
ALTER TABLE "raffle_draw_secrets" DROP CONSTRAINT "raffle_draw_secrets_raffle_id_fkey";

-- DropForeignKey
ALTER TABLE "discount_redemptions" DROP CONSTRAINT "discount_redemptions_code_id_fkey";

-- DropForeignKey
ALTER TABLE "discount_redemptions" DROP CONSTRAINT "discount_redemptions_user_id_fkey";

-- DropForeignKey
ALTER TABLE "discount_redemptions" DROP CONSTRAINT "discount_redemptions_transaction_id_fkey";

-- DropForeignKey
ALTER TABLE "refunds" DROP CONSTRAINT "refunds_raffle_id_fkey";

-- AlterTable
ALTER TABLE "payment_transactions" ADD COLUMN     "receipt_hash" TEXT;

-- AlterTable
ALTER TABLE "uploads" ADD COLUMN     "sha256" TEXT;

-- AlterTable
ALTER TABLE "referral_rewards" ADD COLUMN     "delivered_at" TIMESTAMPTZ(6),
ADD COLUMN     "percent" DOUBLE PRECISION,
ADD COLUMN     "validity_days" INTEGER;

-- CreateTable
CREATE TABLE "subscription_periods" (
    "id" UUID NOT NULL,
    "subscription_id" UUID NOT NULL,
    "payment_transaction_id" UUID,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "max_concurrent_raffles" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_periods_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subscription_periods_payment_transaction_id_key" ON "subscription_periods"("payment_transaction_id");

-- CreateIndex
CREATE INDEX "subscription_periods_subscription_id_starts_at_idx" ON "subscription_periods"("subscription_id", "starts_at");

-- CreateIndex
CREATE INDEX "payment_transactions_receipt_hash_idx" ON "payment_transactions"("receipt_hash");

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_periods" ADD CONSTRAINT "subscription_periods_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_periods" ADD CONSTRAINT "subscription_periods_payment_transaction_id_fkey" FOREIGN KEY ("payment_transaction_id") REFERENCES "payment_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "raffle_entries" ADD CONSTRAINT "raffle_entries_raffle_id_fkey" FOREIGN KEY ("raffle_id") REFERENCES "raffles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "raffle_entries" ADD CONSTRAINT "raffle_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "raffle_entries" ADD CONSTRAINT "raffle_entries_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "raffle_entries" ADD CONSTRAINT "raffle_entries_payment_transaction_id_fkey" FOREIGN KEY ("payment_transaction_id") REFERENCES "payment_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "winners" ADD CONSTRAINT "winners_raffle_id_fkey" FOREIGN KEY ("raffle_id") REFERENCES "raffles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "winners" ADD CONSTRAINT "winners_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "winners" ADD CONSTRAINT "winners_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "raffle_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_raffle_id_fkey" FOREIGN KEY ("raffle_id") REFERENCES "raffles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_discount_code_id_fkey" FOREIGN KEY ("discount_code_id") REFERENCES "discount_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "raffle_draw_secrets" ADD CONSTRAINT "raffle_draw_secrets_raffle_id_fkey" FOREIGN KEY ("raffle_id") REFERENCES "raffles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_redemptions" ADD CONSTRAINT "discount_redemptions_code_id_fkey" FOREIGN KEY ("code_id") REFERENCES "discount_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_redemptions" ADD CONSTRAINT "discount_redemptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_redemptions" ADD CONSTRAINT "discount_redemptions_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "payment_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_raffle_id_fkey" FOREIGN KEY ("raffle_id") REFERENCES "raffles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Las recompensas anteriores ya se entregaron
UPDATE "referral_rewards" SET "delivered_at" = "created_at";

-- Un período para cada plan vigente, con los beneficios de hoy: editar el plan desde ahora no los cambia
INSERT INTO "subscription_periods" ("id", "subscription_id", "starts_at", "ends_at", "max_concurrent_raffles")
SELECT gen_random_uuid(), s."id", COALESCE(s."current_period_start", s."created_at"), s."current_period_end", p."max_concurrent_raffles"
FROM "subscriptions" s
JOIN "plans" p ON p."id" = s."plan_id"
WHERE s."status" = 'active' AND s."current_period_end" > COALESCE(s."current_period_start", s."created_at");

-- Referencia sin espacios ni signos: la misma expresión que usa src/lib/payments/duplicates.ts
CREATE INDEX "payment_transactions_reference_key_idx" ON "payment_transactions" (upper(regexp_replace("receipt_reference", '[[:space:]_.#/-]+', '', 'g')));
