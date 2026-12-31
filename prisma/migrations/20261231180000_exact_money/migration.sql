-- Ningún importe guarda fracciones de centavo. Se redondea lo existente antes de exigirlo
UPDATE "payment_transactions" SET "amount" = ROUND("amount"::numeric, 2)::double precision WHERE "amount" IS NOT NULL AND NOT ("amount" = ROUND("amount"::numeric, 2)::double precision);
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_amount_cents_check" CHECK ("amount" IS NULL OR "amount" = ROUND("amount"::numeric, 2)::double precision);
UPDATE "payment_transactions" SET "subtotal" = ROUND("subtotal"::numeric, 2)::double precision WHERE "subtotal" IS NOT NULL AND NOT ("subtotal" = ROUND("subtotal"::numeric, 2)::double precision);
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_subtotal_cents_check" CHECK ("subtotal" IS NULL OR "subtotal" = ROUND("subtotal"::numeric, 2)::double precision);
UPDATE "payment_transactions" SET "discount_amount" = ROUND("discount_amount"::numeric, 2)::double precision WHERE "discount_amount" IS NOT NULL AND NOT ("discount_amount" = ROUND("discount_amount"::numeric, 2)::double precision);
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_discount_amount_cents_check" CHECK ("discount_amount" IS NULL OR "discount_amount" = ROUND("discount_amount"::numeric, 2)::double precision);
UPDATE "refunds" SET "amount" = ROUND("amount"::numeric, 2)::double precision WHERE "amount" IS NOT NULL AND NOT ("amount" = ROUND("amount"::numeric, 2)::double precision);
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_amount_cents_check" CHECK ("amount" IS NULL OR "amount" = ROUND("amount"::numeric, 2)::double precision);
UPDATE "discount_redemptions" SET "amount" = ROUND("amount"::numeric, 2)::double precision WHERE "amount" IS NOT NULL AND NOT ("amount" = ROUND("amount"::numeric, 2)::double precision);
ALTER TABLE "discount_redemptions" ADD CONSTRAINT "discount_redemptions_amount_cents_check" CHECK ("amount" IS NULL OR "amount" = ROUND("amount"::numeric, 2)::double precision);
UPDATE "raffles" SET "ticket_price" = ROUND("ticket_price"::numeric, 2)::double precision WHERE "ticket_price" IS NOT NULL AND NOT ("ticket_price" = ROUND("ticket_price"::numeric, 2)::double precision);
ALTER TABLE "raffles" ADD CONSTRAINT "raffles_ticket_price_cents_check" CHECK ("ticket_price" IS NULL OR "ticket_price" = ROUND("ticket_price"::numeric, 2)::double precision);
UPDATE "raffles" SET "prize_cost" = ROUND("prize_cost"::numeric, 2)::double precision WHERE "prize_cost" IS NOT NULL AND NOT ("prize_cost" = ROUND("prize_cost"::numeric, 2)::double precision);
ALTER TABLE "raffles" ADD CONSTRAINT "raffles_prize_cost_cents_check" CHECK ("prize_cost" IS NULL OR "prize_cost" = ROUND("prize_cost"::numeric, 2)::double precision);
UPDATE "raffles" SET "extra_costs" = ROUND("extra_costs"::numeric, 2)::double precision WHERE "extra_costs" IS NOT NULL AND NOT ("extra_costs" = ROUND("extra_costs"::numeric, 2)::double precision);
ALTER TABLE "raffles" ADD CONSTRAINT "raffles_extra_costs_cents_check" CHECK ("extra_costs" IS NULL OR "extra_costs" = ROUND("extra_costs"::numeric, 2)::double precision);
UPDATE "raffles" SET "cash_amount" = ROUND("cash_amount"::numeric, 2)::double precision WHERE "cash_amount" IS NOT NULL AND NOT ("cash_amount" = ROUND("cash_amount"::numeric, 2)::double precision);
ALTER TABLE "raffles" ADD CONSTRAINT "raffles_cash_amount_cents_check" CHECK ("cash_amount" IS NULL OR "cash_amount" = ROUND("cash_amount"::numeric, 2)::double precision);
UPDATE "plans" SET "price" = ROUND("price"::numeric, 2)::double precision WHERE "price" IS NOT NULL AND NOT ("price" = ROUND("price"::numeric, 2)::double precision);
ALTER TABLE "plans" ADD CONSTRAINT "plans_price_cents_check" CHECK ("price" IS NULL OR "price" = ROUND("price"::numeric, 2)::double precision);

-- Última comprobación diaria del dinero: cuándo y qué no cuadra
ALTER TABLE "worker_status" ADD COLUMN "money_checked_at" TIMESTAMPTZ(6);
ALTER TABLE "worker_status" ADD COLUMN "money_problems" JSONB;
