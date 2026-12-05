-- Место по умолчанию у шаблона события.
ALTER TABLE "EventTemplate" ADD COLUMN "place" TEXT;

-- Цена «с человека» у шаблона активности больше не нужна: её каждый раз вводят заново.
ALTER TABLE "ActivityTemplate" DROP COLUMN "price";
