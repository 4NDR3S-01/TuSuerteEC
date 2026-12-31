-- AlterTable
ALTER TABLE "users" ADD COLUMN "suspension_code" TEXT;

-- Las suspensiones anteriores muestran el motivo general; el detalle escrito sigue siendo interno
UPDATE "users" SET "suspension_code" = 'review' WHERE "suspended_at" IS NOT NULL;
