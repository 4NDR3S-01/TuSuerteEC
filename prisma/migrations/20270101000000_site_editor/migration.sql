-- Textos del sitio: versiones publicadas (no cambian) y un borrador por documento
CREATE TABLE "site_versions" (
    "id" UUID NOT NULL,
    "document" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "published_by" UUID,
    "published_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "site_versions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "site_versions_document_number_key" ON "site_versions"("document", "number");

CREATE TABLE "site_drafts" (
    "document" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "token" UUID NOT NULL,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "site_drafts_pkey" PRIMARY KEY ("document")
);

-- Las bases de un sorteo son las que estaban publicadas al abrirlo: ninguna versión se edita ni se borra
CREATE FUNCTION site_versions_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Las versiones publicadas no se modifican';
END $$;
CREATE TRIGGER site_versions_append_only BEFORE UPDATE OR DELETE ON "site_versions"
  FOR EACH ROW EXECUTE FUNCTION site_versions_append_only();

-- Cuándo se publicó cada sorteo: decide qué versión de las bases le corresponde
ALTER TABLE "raffles" ADD COLUMN "published_at" TIMESTAMPTZ(6);
UPDATE "raffles" r SET "published_at" = COALESCE(
  (SELECT max(a."created_at") FROM "audit_logs" a WHERE a."entity_type" = 'raffle' AND a."entity_id" = r."id"::text AND a."action" = 'raffle.status_change' AND a."data"->>'to' = 'active'),
  r."created_at"
) WHERE r."status" <> 'draft';
