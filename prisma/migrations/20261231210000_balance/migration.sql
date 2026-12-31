-- Saldo prepagado: libro de movimientos de solo agregar, en centavos
CREATE TABLE "balance_accounts" (
    "user_id" UUID NOT NULL,
    "cents" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "balance_accounts_pkey" PRIMARY KEY ("user_id"),
    CONSTRAINT "balance_accounts_cents_check" CHECK ("cents" >= 0)
);

CREATE TABLE "balance_adjustments" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "cents" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "requested_by" UUID NOT NULL,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "balance_adjustments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "balance_adjustments_cents_check" CHECK ("cents" <> 0),
    CONSTRAINT "balance_adjustments_two_people_check" CHECK ("requested_by" <> "user_id" AND ("decided_by" IS NULL OR "decided_by" <> "user_id") AND ("status" <> 'approved' OR "decided_by" <> "requested_by"))
);

CREATE TABLE "balance_movements" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "cents" INTEGER NOT NULL,
    "balance_after" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "transaction_id" UUID,
    "refund_id" UUID,
    "adjustment_id" UUID,
    "actor_id" UUID,
    "seq" BIGSERIAL NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "balance_movements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "balance_movements_amounts_check" CHECK ("cents" <> 0 AND "balance_after" >= 0)
);

CREATE UNIQUE INDEX "balance_movements_key_key" ON "balance_movements"("key");
CREATE INDEX "balance_movements_user_id_seq_idx" ON "balance_movements"("user_id", "seq");
CREATE INDEX "balance_movements_transaction_id_idx" ON "balance_movements"("transaction_id");
CREATE INDEX "balance_adjustments_status_idx" ON "balance_adjustments"("status");
CREATE INDEX "balance_adjustments_user_id_idx" ON "balance_adjustments"("user_id");

ALTER TABLE "balance_accounts" ADD CONSTRAINT "balance_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "balance_adjustments" ADD CONSTRAINT "balance_adjustments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "balance_adjustments" ADD CONSTRAINT "balance_adjustments_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "balance_adjustments" ADD CONSTRAINT "balance_adjustments_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "balance_movements" ADD CONSTRAINT "balance_movements_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "balance_accounts"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "balance_movements" ADD CONSTRAINT "balance_movements_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "payment_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "balance_movements" ADD CONSTRAINT "balance_movements_refund_id_fkey" FOREIGN KEY ("refund_id") REFERENCES "refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "balance_movements" ADD CONSTRAINT "balance_movements_adjustment_id_fkey" FOREIGN KEY ("adjustment_id") REFERENCES "balance_adjustments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Un movimiento no se edita ni se borra: un error se corrige con otro
CREATE FUNCTION balance_movements_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Los movimientos de saldo no se modifican';
END $$;
CREATE TRIGGER balance_movements_append_only BEFORE UPDATE OR DELETE ON "balance_movements"
  FOR EACH ROW EXECUTE FUNCTION balance_movements_append_only();

-- Una devolución puede ir al banco o al saldo; sin pago de origen, es un retiro de saldo
ALTER TABLE "refunds" ALTER COLUMN "transaction_id" DROP NOT NULL;
ALTER TABLE "refunds" ADD COLUMN "destination" TEXT NOT NULL DEFAULT 'bank';
