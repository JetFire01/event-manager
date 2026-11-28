-- Ники больше не обязаны быть уникальными (ограничение осталось от входа по PIN)
DROP INDEX IF EXISTS "User_nickname_pinHash_key";

-- @username в Telegram храним в нижнем регистре
UPDATE "User" SET "telegramUsername" = lower("telegramUsername") WHERE "telegramUsername" IS NOT NULL;

-- CreateIndex
CREATE INDEX "User_telegramUsername_idx" ON "User"("telegramUsername");

-- CreateTable
CREATE TABLE "EventInvite" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "eventId" TEXT NOT NULL,
    "telegramUsername" TEXT NOT NULL,
    "invitedBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EventInvite_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "EventInvite_eventId_telegramUsername_key" ON "EventInvite"("eventId", "telegramUsername");

-- CreateIndex
CREATE INDEX "EventInvite_telegramUsername_idx" ON "EventInvite"("telegramUsername");
