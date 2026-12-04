-- Нормы продуктов уезжают из шаблонов тусовок в общий справочник блюд.

-- CreateTable
CREATE TABLE "Dish" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "ingredients" TEXT NOT NULL DEFAULT '[]',
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- Перенос: каждый подблок foodNorms ({ name, items: [{ product, quantity, unit }] })
-- становится блюдом. Подблоки без названия и продукты без названия пропускаем.
-- Одинаковые названия (без учёта пробелов по краям; регистр SQLite сравнивает
-- только у латиницы) не дублируем: остаётся блюдо из самого раннего шаблона.
INSERT INTO "Dish" ("id", "name", "ingredients", "createdBy", "createdAt", "updatedAt")
SELECT
    'c' || lower(hex(randomblob(12))),
    "name",
    "ingredients",
    "createdBy",
    "createdAt",
    strftime('%Y-%m-%dT%H:%M:%f', 'now') || '+00:00'
FROM (
    SELECT
        trim(json_extract(sb.value, '$.name')) AS "name",
        (
            SELECT json_group_array(json_object(
                'product', trim(CAST(json_extract(p.value, '$.product') AS TEXT)),
                'quantity', trim(coalesce(CAST(json_extract(p.value, '$.quantity') AS TEXT), '')),
                'unit', trim(coalesce(CAST(json_extract(p.value, '$.unit') AS TEXT), ''))
            ))
            FROM (
                SELECT it.value AS value
                FROM json_each(
                    CASE WHEN json_type(sb.value, '$.items') = 'array'
                         THEN json_extract(sb.value, '$.items') END
                ) AS it
                WHERE json_type(it.value) = 'object'
                ORDER BY it.key
            ) AS p
            WHERE trim(coalesce(CAST(json_extract(p.value, '$.product') AS TEXT), '')) <> ''
        ) AS "ingredients",
        t."createdBy" AS "createdBy",
        t."createdAt" AS "createdAt",
        ROW_NUMBER() OVER (
            PARTITION BY lower(trim(json_extract(sb.value, '$.name')))
            ORDER BY t."createdAt", t."id", sb.key
        ) AS rn
    FROM "EventTemplate" AS t,
         json_each(
             CASE WHEN json_valid(t."foodNorms") THEN
                 CASE WHEN json_type(t."foodNorms") = 'array' THEN t."foodNorms" END
             END
         ) AS sb
    WHERE json_type(sb.value) = 'object'
      AND json_type(sb.value, '$.name') = 'text'
      AND trim(json_extract(sb.value, '$.name')) <> ''
)
WHERE rn = 1;

-- AlterTable
ALTER TABLE "EventTemplate" DROP COLUMN "foodNorms";
