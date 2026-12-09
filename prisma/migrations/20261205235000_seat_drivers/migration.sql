-- Водитель (кто платит за бензин) больше не сидит в машине автоматически — записывается
-- сам, как все. Чтобы у уже созданных тусовок не поменялись места и доли бензина,
-- записываем нынешних водителей в их машины: в каждую сторону, куда машина едет.
-- В каждую сторону человек едет только в одном транспорте, поэтому пропускаем сторону,
-- куда он уже записан, а из нескольких его машин в одну сторону берём первую по порядку.
-- Старые машины, где водитель указан только ником (fuelBuyerName), не трогаем.
WITH "legs" AS (
    SELECT bi."id" AS "itemId", b."eventId", json_extract(bi."data", '$.fuelBuyerUserId') AS "userId",
           'book_seat' AS "claimType",
           CASE WHEN json_extract(bi."data", '$.direction') = 'back' THEN 'back' ELSE 'there' END AS "dir",
           b."sortOrder" AS "blockOrder", bi."sortOrder" AS "itemOrder"
    FROM "BlockItem" bi JOIN "Block" b ON b."id" = bi."blockId"
    WHERE b."type" = 'transport' AND json_extract(bi."data", '$.transportType') = 'car'
    UNION ALL
    SELECT bi."id", b."eventId", json_extract(bi."data", '$.fuelBuyerUserId'),
           'book_seat_back', 'back', b."sortOrder", bi."sortOrder"
    FROM "BlockItem" bi JOIN "Block" b ON b."id" = bi."blockId"
    WHERE b."type" = 'transport' AND json_extract(bi."data", '$.transportType') = 'car'
      AND json_extract(bi."data", '$.direction') = 'both'
),
"seated" AS (
    SELECT c."userId", b."eventId",
           CASE WHEN c."claimType" = 'book_seat_back' OR json_extract(bi."data", '$.direction') = 'back'
                THEN 'back' ELSE 'there' END AS "dir"
    FROM "Claim" c
    JOIN "BlockItem" bi ON bi."id" = c."blockItemId"
    JOIN "Block" b ON b."id" = bi."blockId"
    WHERE b."type" = 'transport'
      AND (c."claimType" = 'book_seat'
           OR (c."claimType" = 'book_seat_back' AND json_extract(bi."data", '$.direction') = 'both'))
),
"candidates" AS (
    SELECT l.*, row_number() OVER (
        PARTITION BY l."eventId", l."userId", l."dir" ORDER BY l."blockOrder", l."itemOrder", l."itemId"
    ) AS "n"
    FROM "legs" l
    WHERE typeof(l."userId") = 'text' AND l."userId" <> ''
      AND EXISTS (SELECT 1 FROM "Participant" p WHERE p."eventId" = l."eventId" AND p."userId" = l."userId")
      AND NOT EXISTS (
          SELECT 1 FROM "seated" s WHERE s."userId" = l."userId" AND s."eventId" = l."eventId" AND s."dir" = l."dir"
      )
)
INSERT INTO "Claim" ("id", "blockItemId", "userId", "claimType", "data", "updatedAt")
SELECT 'c' || lower(hex(randomblob(12))), "itemId", "userId", "claimType", '{}',
       strftime('%Y-%m-%dT%H:%M:%f', 'now') || '+00:00'
FROM "candidates"
WHERE "n" = 1;
