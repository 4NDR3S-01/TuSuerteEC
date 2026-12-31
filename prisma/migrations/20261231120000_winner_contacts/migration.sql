-- CreateTable
CREATE TABLE "winner_contacts" (
    "id" UUID NOT NULL,
    "winner_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "result" TEXT NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "winner_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "winner_contacts_winner_id_created_at_idx" ON "winner_contacts"("winner_id", "created_at");

-- AddForeignKey
ALTER TABLE "winner_contacts" ADD CONSTRAINT "winner_contacts_winner_id_fkey" FOREIGN KEY ("winner_id") REFERENCES "winners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "winner_contacts" ADD CONSTRAINT "winner_contacts_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Antes, una llamada sin respuesta también marcaba «contactado»: no prueba que la persona se enteró.
-- Quien todavía no acepta vuelve a «por contactar»; los intentos y las notas se conservan.
UPDATE "winners" SET "status" = 'pending_contact', "contacted_at" = NULL WHERE "status" = 'contacted';
