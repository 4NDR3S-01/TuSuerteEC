-- Último aviso al ganador y vencimiento de los correos en cola
ALTER TABLE "winners" ADD COLUMN "final_notice_at" TIMESTAMPTZ(6);

ALTER TABLE "email_outbox" ADD COLUMN "expires_at" TIMESTAMPTZ(6);
ALTER TABLE "email_outbox" DROP CONSTRAINT "email_outbox_status_check";
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_status_check" CHECK ("status" IN ('pending', 'sent', 'failed', 'expired'));
