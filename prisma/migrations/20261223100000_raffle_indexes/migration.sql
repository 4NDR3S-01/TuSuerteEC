-- La ficha de cada sorteo consulta sus pagos y devoluciones
CREATE INDEX "payment_transactions_raffle_id_status_idx" ON "payment_transactions"("raffle_id", "status");
CREATE INDEX "refunds_raffle_id_idx" ON "refunds"("raffle_id");
