-- AlterTable
ALTER TABLE "raffles" ADD COLUMN "cash_amount" DOUBLE PRECISION;

-- Monto por ganador: si existe, es positivo
ALTER TABLE "raffles" ADD CONSTRAINT "raffles_cash_amount_positive" CHECK ("cash_amount" IS NULL OR "cash_amount" > 0);

-- CreateTable
CREATE TABLE "raffle_photos" (
    "id" UUID NOT NULL,
    "raffle_id" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "caption" TEXT,
    "position" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "transparent" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "raffle_photos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "raffle_photos_raffle_id_position_key" ON "raffle_photos"("raffle_id", "position");

-- AddForeignKey
ALTER TABLE "raffle_photos" ADD CONSTRAINT "raffle_photos_raffle_id_fkey" FOREIGN KEY ("raffle_id") REFERENCES "raffles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- backfill
INSERT INTO "raffle_photos" ("id", "raffle_id", "url", "position", "width", "height", "transparent")
SELECT gen_random_uuid(), r."id", r."image_url", 0, u."width", u."height", COALESCE(u."transparent", false)
FROM "raffles" r
LEFT JOIN "uploads" u ON u."folder" = 'raffle-prizes' AND u."file_name" = substring(r."image_url" from '[^/]+$')
WHERE r."image_url" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "raffle_photos" p WHERE p."raffle_id" = r."id" AND p."position" = 0)
