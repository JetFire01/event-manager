-- Все разделы страницы тусовки теперь есть у каждой тусовки: дописываем недостающие
-- блоки старым тусовкам (новые получают их при создании, см. EVENT_SECTION_BLOCKS
-- в src/lib/blocks.ts). Выбор разделов в шаблоне больше не нужен.
INSERT INTO "Block" ("id", "eventId", "type", "title", "config", "sortOrder", "updatedAt")
SELECT
    'c' || lower(hex(randomblob(12))),
    e."id",
    s."type",
    s."title",
    '{}',
    coalesce((SELECT max(b."sortOrder") FROM "Block" b WHERE b."eventId" = e."id"), -1) + 1 + s."pos",
    strftime('%Y-%m-%dT%H:%M:%f', 'now') || '+00:00'
FROM "Event" e
CROSS JOIN (
    SELECT 0 AS "pos", 'date_place' AS "type", 'Дата и место' AS "title"
    UNION ALL SELECT 1, 'transport', 'Транспорт'
    UNION ALL SELECT 2, 'tent', 'Палатки и ночлег'
    UNION ALL SELECT 3, 'equipment', 'Материалы и оснастка'
    UNION ALL SELECT 4, 'food', 'Еда и продукты'
    UNION ALL SELECT 5, 'menu', 'Меню'
    UNION ALL SELECT 6, 'activities', 'События и мероприятия'
    UNION ALL SELECT 7, 'afterparty', 'Комментарии афтепати'
) s
WHERE NOT EXISTS (
    SELECT 1 FROM "Block" b WHERE b."eventId" = e."id" AND b."type" = s."type"
);

ALTER TABLE "EventTemplate" DROP COLUMN "blockTypes";

-- Отмеченные переводы в разделе «Деньги».
CREATE TABLE "Transfer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "eventId" TEXT NOT NULL,
    "fromUserId" TEXT NOT NULL,
    "toUserId" TEXT NOT NULL,
    "amount" REAL NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Transfer_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "Transfer_eventId_idx" ON "Transfer"("eventId");
