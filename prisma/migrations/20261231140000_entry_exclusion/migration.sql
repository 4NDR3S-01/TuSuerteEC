-- AlterTable
ALTER TABLE "raffle_entries" ADD COLUMN "excluded_at" TIMESTAMPTZ(6),
ADD COLUMN "excluded_reason" TEXT;
