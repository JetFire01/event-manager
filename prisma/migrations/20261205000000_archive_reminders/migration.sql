-- Архив: через 30 дней после окончания тусовка только для чтения (переводы можно отмечать).
-- keepActive — организатор вернул тусовку из архива, автоматически она туда больше не уходит.
ALTER TABLE "Event" ADD COLUMN "archivedAt" DATETIME;
ALTER TABLE "Event" ADD COLUMN "keepActive" BOOLEAN NOT NULL DEFAULT false;
-- Когда бот напомнил должникам (один раз, на следующий день после окончания).
ALTER TABLE "Event" ADD COLUMN "debtReminderSentAt" DATETIME;
