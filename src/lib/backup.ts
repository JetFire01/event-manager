// Раз в месяц отправляет копию базы владельцу в Telegram: SD-карта на Pi может
// умереть, а копия в чате с ботом останется.

import { readFile, rm, writeFile } from "fs/promises";
import { createClient } from "@libsql/client";
import { prisma } from "@/lib/db";
import { adminTelegramIds } from "@/lib/admin";
import { isTelegramConfigured, tg, tgUpload } from "@/lib/telegram";

const DAY_MS = 24 * 60 * 60 * 1000;
const BACKUP_EVERY_MS = 30 * DAY_MS;
const CHECK_EVERY_MS = 60 * 60 * 1000;
// Даём серверу запуститься, а Pi — выставить часы после включения.
const FIRST_CHECK_MS = Number(process.env.BACKUP_FIRST_CHECK_MS) || 60_000;

// Дублируем в памяти: если файл с отметкой не запишется, копии не пойдут каждый час.
let lastSentAt = 0;
let lastFailureNoticeAt = 0;

function databasePath(): string | null {
  const url = process.env.DATABASE_URL;
  return url?.startsWith("file:") ? url.slice("file:".length).split("?")[0] : null;
}

// В копии — данные всех тусовок, в том числе закрытых, поэтому она уходит
// одному человеку: первому в ADMIN_TELEGRAM_IDS.
function recipient(): string | null {
  return [...adminTelegramIds()][0] ?? null;
}

async function readLastSent(statePath: string): Promise<number> {
  try {
    return Date.parse((await readFile(statePath, "utf8")).trim()) || 0;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return 0;
    throw err;
  }
}

// Открываем копию отдельно от рабочей базы: так видно, что файл действительно читается.
async function inspect(path: string): Promise<{ events: number; users: number }> {
  const db = createClient({ url: `file:${path}` });
  try {
    const check = await db.execute("PRAGMA integrity_check");
    const verdict = String(check.rows[0]?.[0]);
    if (verdict !== "ok") throw new Error(`копия базы повреждена: ${verdict}`);
    const counts = await db.execute(
      'SELECT (SELECT count(*) FROM "Event"), (SELECT count(*) FROM "User")'
    );
    return { events: Number(counts.rows[0][0]), users: Number(counts.rows[0][1]) };
  } finally {
    db.close();
  }
}

async function sendBackup(dbPath: string, chatId: string) {
  const copyPath = `${dbPath}.backup-tmp`;
  try {
    await rm(copyPath, { force: true });
    // Целостный снимок работающей базы, вместе с тем, что ещё лежит в -wal.
    await prisma.$executeRaw`VACUUM INTO ${copyPath}`;
    const { events, users } = await inspect(copyPath);
    const now = new Date();
    await tgUpload(
      "sendDocument",
      {
        chat_id: chatId,
        caption:
          `Копия базы Tusovka, ${now.toLocaleDateString("ru-RU")}.\n` +
          `Тусовок: ${events}, пользователей: ${users}.\n\n` +
          "Внутри личные данные участников — не пересылай.",
      },
      "document",
      new Blob([await readFile(copyPath)]),
      `tusovka-${now.toISOString().slice(0, 10)}.db`
    );
  } finally {
    await rm(copyPath, { force: true }).catch(() => {});
  }
}

async function checkBackup(dbPath: string, chatId: string) {
  const statePath = `${dbPath}.last-backup`;
  try {
    lastSentAt = Math.max(lastSentAt, await readLastSent(statePath));
    if (Date.now() - lastSentAt < BACKUP_EVERY_MS) return;

    await sendBackup(dbPath, chatId);
    lastSentAt = Date.now();
    await writeFile(statePath, new Date(lastSentAt).toISOString() + "\n");
    console.log("[backup] копия базы отправлена в Telegram");
  } catch (err) {
    console.error("[backup] ошибка:", err);
    if (Date.now() - lastFailureNoticeAt < DAY_MS) return;
    lastFailureNoticeAt = Date.now();
    const reason = err instanceof Error ? err.message : String(err);
    await tg("sendMessage", {
      chat_id: chatId,
      text: `Не получилось сделать копию базы Tusovka: ${reason}`.replace(/\n{2,}/g, " ").slice(0, 1000),
    }).catch(() => {});
  }
}

export function startBackups() {
  // Только на сервере: dev-база никому не нужна.
  if (process.env.NODE_ENV !== "production" || !isTelegramConfigured()) return;
  const dbPath = databasePath();
  const chatId = recipient();
  if (!dbPath || !chatId) {
    console.log("[backup] нужны DATABASE_URL=file:… и ADMIN_TELEGRAM_IDS — копии выключены");
    return;
  }
  setTimeout(() => void checkBackup(dbPath, chatId), FIRST_CHECK_MS).unref();
  setInterval(() => void checkBackup(dbPath, chatId), CHECK_EVERY_MS).unref();
}
