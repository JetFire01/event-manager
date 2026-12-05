-- Порядок строк внутри блока (алкоголь, список покупок): его можно менять перетаскиванием.
ALTER TABLE "BlockItem" ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0;
-- Старые строки остаются в том порядке, в каком показывались до сих пор (по порядку добавления).
UPDATE "BlockItem" SET "sortOrder" = (
  SELECT COUNT(*) FROM "BlockItem" AS "earlier"
  WHERE "earlier"."blockId" = "BlockItem"."blockId" AND "earlier"."rowid" < "BlockItem"."rowid"
);
