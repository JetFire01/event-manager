import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { prisma } from "@/lib/db";
import { TgUser, tgDisplayName } from "@/lib/telegram";
import { applyInvites } from "@/lib/invites";

export const TG_LOGIN_TTL_MS = 10 * 60 * 1000;

export function newLoginToken(): string {
  // Telegram разрешает в start-параметре [A-Za-z0-9_-] до 64 символов.
  return randomBytes(24).toString("base64url");
}

// Браузер генерирует случайный секрет и присылает его при создании заявки
// и при каждой проверке статуса. Забрать сессию может только он.
export function isValidSecret(secret: unknown): secret is string {
  return typeof secret === "string" && /^[A-Za-z0-9_-]{32,128}$/.test(secret);
}

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export function secretMatches(secret: string, hash: string | null): boolean {
  if (!hash) return false;
  const a = Buffer.from(hashSecret(secret), "hex");
  const b = Buffer.from(hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function cleanupExpiredLogins() {
  await prisma.telegramLogin.deleteMany({
    where: { expiresAt: { lt: new Date(Date.now() - 60 * 60 * 1000) } },
  });
}

export type ConfirmResult =
  | { ok: true; nickname: string; linked: boolean }
  | { ok: false; reason: "not_found" | "expired" | "already_used" | "telegram_taken" };

// @username в Telegram уникален: если он висит на другом аккаунте,
// значит там он устарел (человек сменил username) — снимаем.
async function releaseUsername(telegramId: string, telegramUsername: string | null) {
  if (!telegramUsername) return;
  await prisma.user.updateMany({
    where: { telegramUsername, NOT: { telegramId } },
    data: { telegramUsername: null },
  });
}

const usernameOf = (from: TgUser) => (from.username ? from.username.toLowerCase() : null);

// Пользователь с этим Telegram: находим или создаём. Нужен при входе на сайте и когда
// человек приходит в тусовку по ссылке-приглашению прямо в боте.
export async function ensureTelegramUser(from: TgUser) {
  const telegramId = String(from.id);
  const telegramUsername = usernameOf(from);
  await releaseUsername(telegramId, telegramUsername);
  const existing = await prisma.user.findUnique({ where: { telegramId } });
  const user = existing
    ? await prisma.user.update({
        where: { id: existing.id },
        data: { telegramUsername },
      })
    : await prisma.user.create({
        data: { nickname: tgDisplayName(from), telegramId, telegramUsername },
      });
  await applyInvites(user.id, telegramUsername);
  return user;
}

// Вызывается ботом, когда пользователь нажал «Подтвердить».
export async function confirmTelegramLogin(
  token: string,
  from: TgUser
): Promise<ConfirmResult> {
  const login = await prisma.telegramLogin.findUnique({ where: { id: token } });
  if (!login) return { ok: false, reason: "not_found" };
  if (login.status !== "pending") return { ok: false, reason: "already_used" };
  if (login.expiresAt < new Date()) return { ok: false, reason: "expired" };

  // Привязка Telegram к уже существующему аккаунту.
  if (login.linkUserId) {
    const telegramId = String(from.id);
    const telegramUsername = usernameOf(from);
    await releaseUsername(telegramId, telegramUsername);
    const existing = await prisma.user.findUnique({ where: { telegramId } });
    if (existing && existing.id !== login.linkUserId) {
      await prisma.telegramLogin.update({
        where: { id: token },
        data: { status: "failed", error: "telegram_taken" },
      });
      return { ok: false, reason: "telegram_taken" };
    }
    const user = await prisma.user.update({
      where: { id: login.linkUserId },
      data: { telegramId, telegramUsername },
    });
    await applyInvites(user.id, telegramUsername);
    await prisma.telegramLogin.update({
      where: { id: token },
      data: { status: "confirmed", userId: user.id },
    });
    return { ok: true, nickname: user.nickname, linked: true };
  }

  // Обычный вход: находим пользователя по Telegram или создаём нового.
  const user = await ensureTelegramUser(from);
  await prisma.telegramLogin.update({
    where: { id: token },
    data: { status: "confirmed", userId: user.id },
  });
  return { ok: true, nickname: user.nickname, linked: false };
}
