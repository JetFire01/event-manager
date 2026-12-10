-- «Транспорт»: каждая позиция — один переезд. «Туда и обратно» (direction = 'both') делится
-- на два переезда: обратный — новая позиция с id = <id>_back, туда переходят записи
-- book_seat_back (теперь book_seat). Бензин машины (fuelCost, fuelBuyer*) становится ценой
-- переезда (cost, buyer*), которая делится на едущих; у «туда и обратно» — пополам, лишняя
-- копейка — туда (как раньше в fuel.ts). Поля направления, обратной дороги и бензина убраны.

-- 1. Обратный переезд: выезд — из обратной дороги, куда — откуда выезжали туда. Направление
-- у копии сразу убрано, чтобы шаги ниже (по direction = 'both') правили только переезд туда.
INSERT INTO "BlockItem" ("id", "blockId", "name", "data", "sortOrder", "updatedAt")
SELECT "id" || '_back', "blockId", "name",
  json_set(json_remove("data", '$.direction'),
    '$.departureDate', coalesce(json_extract("data", '$.backDate'), ''),
    '$.startTime', coalesce(json_extract("data", '$.backTime'), ''),
    '$.startPlace', coalesce(json_extract("data", '$.backPlace'), ''),
    '$.toPlace', coalesce(json_extract("data", '$.startPlace'), '')),
  "sortOrder", "updatedAt"
FROM "BlockItem"
WHERE "blockId" IN (SELECT "id" FROM "Block" WHERE "type" = 'transport')
  AND json_valid("data") AND json_extract("data", '$.direction') = 'both';

-- 2. Бензин пополам: обратному — меньшая половина, туда — большая.
UPDATE "BlockItem"
SET "data" = json_set("data", '$.fuelCost',
  (CAST(round(json_extract("data", '$.fuelCost') * 100) AS INTEGER) / 2) / 100.0)
WHERE "id" IN (
    SELECT "id" || '_back' FROM "BlockItem"
    WHERE "blockId" IN (SELECT "id" FROM "Block" WHERE "type" = 'transport')
      AND json_valid("data") AND json_extract("data", '$.direction') = 'both')
  AND json_type("data", '$.fuelCost') IN ('integer', 'real');

UPDATE "BlockItem"
SET "data" = json_set("data", '$.fuelCost',
  (CAST(round(json_extract("data", '$.fuelCost') * 100) AS INTEGER)
    - CAST(round(json_extract("data", '$.fuelCost') * 100) AS INTEGER) / 2) / 100.0)
WHERE "blockId" IN (SELECT "id" FROM "Block" WHERE "type" = 'transport')
  AND json_valid("data") AND json_extract("data", '$.direction') = 'both'
  AND json_type("data", '$.fuelCost') IN ('integer', 'real');

-- Туда едут до места, откуда потом уезжают обратно.
UPDATE "BlockItem"
SET "data" = json_set("data", '$.toPlace', json_extract("data", '$.backPlace'))
WHERE "blockId" IN (SELECT "id" FROM "Block" WHERE "type" = 'transport')
  AND json_valid("data") AND json_extract("data", '$.direction') = 'both'
  AND coalesce(json_extract("data", '$.backPlace'), '') <> '';

-- 3. Записи на обратную дорогу — в обратный переезд.
UPDATE "Claim"
SET "blockItemId" = "blockItemId" || '_back', "claimType" = 'book_seat'
WHERE "claimType" = 'book_seat_back'
  AND "blockItemId" IN (
    SELECT "id" FROM "BlockItem"
    WHERE "blockId" IN (SELECT "id" FROM "Block" WHERE "type" = 'transport')
      AND json_valid("data") AND json_extract("data", '$.direction') = 'both');

-- Остались только записи на обратную дорогу у транспорта, который уже не «туда и обратно»:
-- их нигде не было видно и в расчёте они не участвовали.
DELETE FROM "Claim" WHERE "claimType" = 'book_seat_back';

-- 4. Бензин — цена переезда, кто платил за бензин — кто заплатил.
UPDATE "BlockItem"
SET "data" = json_set("data", '$.cost', json_extract("data", '$.fuelCost'))
WHERE "blockId" IN (SELECT "id" FROM "Block" WHERE "type" = 'transport')
  AND json_valid("data") AND json_type("data", '$.fuelCost') IN ('integer', 'real')
  AND json_extract("data", '$.fuelCost') > 0;

UPDATE "BlockItem"
SET "data" = json_set("data", '$.buyerUserId', json_extract("data", '$.fuelBuyerUserId'))
WHERE "blockId" IN (SELECT "id" FROM "Block" WHERE "type" = 'transport')
  AND json_valid("data") AND json_type("data", '$.fuelCost') IN ('integer', 'real')
  AND json_extract("data", '$.fuelCost') > 0
  AND json_type("data", '$.fuelBuyerUserId') = 'text';

UPDATE "BlockItem"
SET "data" = json_set("data", '$.buyerName', json_extract("data", '$.fuelBuyerName'))
WHERE "blockId" IN (SELECT "id" FROM "Block" WHERE "type" = 'transport')
  AND json_valid("data") AND json_type("data", '$.fuelCost') IN ('integer', 'real')
  AND json_extract("data", '$.fuelCost') > 0
  AND json_type("data", '$.fuelBuyerName') = 'text';

-- 5. Старые поля больше не нужны.
UPDATE "BlockItem"
SET "data" = json_remove("data", '$.direction', '$.backDate', '$.backTime', '$.backPlace',
  '$.fuelCost', '$.fuelBuyerUserId', '$.fuelBuyerName', '$.sharedFuel', '$.driverPays')
WHERE "blockId" IN (SELECT "id" FROM "Block" WHERE "type" = 'transport')
  AND json_valid("data");
