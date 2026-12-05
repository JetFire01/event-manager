-- Напоминания перед тусовкой: дата начала, к которой они уже отправлены.
ALTER TABLE "Event" ADD COLUMN "surveyReminderFor" TEXT;
ALTER TABLE "Event" ADD COLUMN "packReminderFor" TEXT;
-- Общий чат компании в Telegram, куда бот присылает сводку.
ALTER TABLE "Event" ADD COLUMN "chatId" TEXT;
CREATE INDEX "Event_chatId_idx" ON "Event"("chatId");
