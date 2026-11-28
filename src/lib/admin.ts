import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";

// Системные админы — Telegram ID через запятую в ADMIN_TELEGRAM_IDS.
// Это не роль в базе: просто у этих аккаунтов появляется вкладка «Админка».
export function adminTelegramIds(): Set<string> {
  return new Set(
    (process.env.ADMIN_TELEGRAM_IDS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

export function isAdminTelegramId(telegramId: string | null | undefined): boolean {
  return !!telegramId && adminTelegramIds().has(telegramId);
}

// Текущий пользователь, если он системный админ; иначе null.
export async function getAdminUser(): Promise<{ userId: string } | null> {
  const session = await getCurrentUser();
  if (!session) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { telegramId: true },
  });
  return isAdminTelegramId(user?.telegramId) ? session : null;
}
