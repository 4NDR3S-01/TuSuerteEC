-- Monto que llegó al banco, en centavos. Vacío: todavía no se confirma (o es un pago anterior a este registro)
ALTER TABLE "payment_transactions" ADD COLUMN "received_cents" INTEGER;
UPDATE "payment_transactions" SET "received_cents" = ROUND("amount"::numeric * 100)::int WHERE "status" IN ('approved', 'completed') OR "money_received";
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_received_check" CHECK ("received_cents" IS NULL OR "received_cents" > 0);

-- Un pago puede tener varias devoluciones: por ejemplo, el excedente y después el resto si se cancela el sorteo
DROP INDEX "refunds_transaction_id_key";
CREATE INDEX "refunds_transaction_id_idx" ON "refunds" ("transaction_id");

-- Boletos de un pago anulado: a diferencia de una exclusión, la persona puede volver a participar
ALTER TABLE "raffle_entries" ADD COLUMN "voided" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "raffle_entries" ADD CONSTRAINT "raffle_entries_voided_check" CHECK (NOT "voided" OR "excluded_at" IS NOT NULL);

-- Correcciones de pagos: solo se agregan
CREATE TABLE "payment_corrections" (
  "id" UUID NOT NULL PRIMARY KEY,
  "transaction_id" UUID NOT NULL REFERENCES "payment_transactions" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('void', 'reopen', 'amount')),
  "reason" TEXT NOT NULL,
  "actor_id" UUID NOT NULL REFERENCES "profiles" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "before" JSONB NOT NULL,
  "after" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "payment_corrections_transaction_id_idx" ON "payment_corrections" ("transaction_id");
CREATE INDEX "payment_corrections_actor_id_idx" ON "payment_corrections" ("actor_id");
CREATE FUNCTION "payment_corrections_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'payment_corrections: las correcciones no se cambian ni se borran';
END $$;
CREATE TRIGGER "payment_corrections_append_only" BEFORE UPDATE OR DELETE ON "payment_corrections" FOR EACH ROW EXECUTE FUNCTION "payment_corrections_append_only"();
