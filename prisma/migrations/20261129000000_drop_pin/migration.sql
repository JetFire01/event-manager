-- Вход по PIN удалён: хэши больше не нужны.
DROP INDEX IF EXISTS "User_nickname_pinHash_key";

-- AlterTable
ALTER TABLE "User" DROP COLUMN "pinHash";
