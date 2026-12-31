-- Dinero mínimo, además de boletos. Vacío en los sorteos ya publicados: conservan su regla
ALTER TABLE "raffles" ADD COLUMN "min_amount_cents" INTEGER;
ALTER TABLE "raffles" ADD CONSTRAINT "raffles_min_amount_cents_check" CHECK ("min_amount_cents" > 0);
