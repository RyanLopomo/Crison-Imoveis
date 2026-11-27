-- Additive gallery; preserve every existing cover and its URL.
ALTER TABLE "Property" ADD COLUMN "imageUrls" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
UPDATE "Property" SET "imageUrls" = ARRAY["imageUrl"] WHERE "imageUrl" <> '';
