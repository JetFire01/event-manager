-- Блок «Алкоголь» теперь есть у каждой тусовки (EVENT_SECTION_BLOCKS в src/lib/blocks.ts):
-- дописываем его старым тусовкам, у которых его нет, после их последнего блока.
INSERT INTO "Block" ("id", "eventId", "type", "title", "config", "sortOrder", "updatedAt")
SELECT
    'c' || lower(hex(randomblob(12))),
    e."id",
    'alcohol',
    'Алкоголь',
    '{}',
    coalesce((SELECT max(b."sortOrder") FROM "Block" b WHERE b."eventId" = e."id"), -1) + 1,
    strftime('%Y-%m-%dT%H:%M:%f', 'now') || '+00:00'
FROM "Event" e
WHERE NOT EXISTS (
    SELECT 1 FROM "Block" b WHERE b."eventId" = e."id" AND b."type" = 'alcohol'
);
