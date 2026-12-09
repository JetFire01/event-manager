-- Валюта тусовки (BYN, USD, CHF): выбирается при создании, менять может организатор.
-- Числа не пересчитываются — это только обозначение. Старым тусовкам — BYN.
ALTER TABLE "Event" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'BYN';
