-- Plazo propio del aviso (por ejemplo, el límite para aceptar un premio): pasado, ya no tiene sentido reenviarlo
ALTER TABLE "email_outbox" ADD COLUMN "deadline" TIMESTAMPTZ(6);
