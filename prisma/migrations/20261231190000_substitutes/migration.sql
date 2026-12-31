-- Suplentes: boletos que se saltaron por ser de quien ya perdió ese puesto
ALTER TABLE "winners" ADD COLUMN "skipped_tickets" TEXT[] DEFAULT ARRAY[]::TEXT[];
