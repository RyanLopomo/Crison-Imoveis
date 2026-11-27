-- Keep previously visible records visible. Future records are drafts by default.
ALTER TABLE "Property" ADD COLUMN "publicationStatus" TEXT NOT NULL DEFAULT 'Rascunho';
UPDATE "Property" SET "publicationStatus" = CASE WHEN "status" = 'Disponível' THEN 'Publicado' ELSE 'Despublicado' END;
CREATE INDEX "Property_publicationStatus_status_featured_updatedAt_idx" ON "Property"("publicationStatus", "status", "featured", "updatedAt");
