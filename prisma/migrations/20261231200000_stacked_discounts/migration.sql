-- Un pago puede usar varios descuentos: cada uno con su importe
DROP INDEX "discount_redemptions_transaction_id_key";
CREATE UNIQUE INDEX "discount_redemptions_transaction_id_code_id_key" ON "discount_redemptions"("transaction_id", "code_id");

-- Los pagos que solo tenían el código en su propia fila
INSERT INTO "discount_redemptions" ("id", "code_id", "user_id", "transaction_id", "status", "amount", "updated_at")
SELECT gen_random_uuid(), p."discount_code_id", p."user_id", p."id",
       CASE WHEN p."status" IN ('approved', 'completed') THEN 'confirmed' WHEN p."status" IN ('pending', 'awaiting') THEN 'pending' ELSE 'released' END,
       p."discount_amount", now()
FROM "payment_transactions" p
WHERE p."discount_code_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "discount_redemptions" d WHERE d."transaction_id" = p."id");

-- La recompensa se anula si la compra que la originó se deshace
ALTER TABLE "referral_rewards" ADD COLUMN "voided_at" TIMESTAMPTZ(6);
