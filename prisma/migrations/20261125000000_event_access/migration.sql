-- AlterTable
ALTER TABLE "Event" ADD COLUMN "code" TEXT;
ALTER TABLE "Event" ADD COLUMN "passwordHash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Event_code_key" ON "Event"("code");

-- Номера существующим ивентам выдаёт приложение при старте (src/lib/event-access.ts).
