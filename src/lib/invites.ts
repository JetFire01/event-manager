import { prisma } from "@/lib/db";
import { tg, isTelegramConfigured } from "@/lib/telegram";

// @username в Telegram: 4–32 символа, латиница/цифры/подчёркивание. Храним без @ и в нижнем регистре.
export function normalizeUsername(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const u = input.trim().replace(/^@/, "").toLowerCase();
  return /^[a-z0-9_]{4,32}$/.test(u) ? u : null;
}

export type InviteResult = {
  username: string;
  status: "added" | "invited" | "already";
  nickname?: string;
};

// Добавляет людей в ивент по @username: известных — сразу участниками,
// остальных — приглашением, которое сработает при их первом входе.
export async function addPeopleToEvent(
  eventId: string,
  usernames: string[],
  invitedBy: string
): Promise<InviteResult[]> {
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { title: true, code: true },
  });
  if (!event) return [];

  const results: InviteResult[] = [];
  for (const username of [...new Set(usernames)]) {
    const user = await prisma.user.findFirst({
      where: { telegramUsername: username },
      select: { id: true, nickname: true, telegramId: true },
    });

    if (!user) {
      await prisma.eventInvite.upsert({
        where: { eventId_telegramUsername: { eventId, telegramUsername: username } },
        create: { eventId, telegramUsername: username, invitedBy },
        update: {},
      });
      results.push({ username, status: "invited" });
      continue;
    }

    const existing = await prisma.participant.findUnique({
      where: { eventId_userId: { eventId, userId: user.id } },
      select: { id: true },
    });
    if (existing) {
      results.push({ username, status: "already", nickname: user.nickname });
      continue;
    }

    await prisma.participant.create({
      data: { eventId, userId: user.id, attending: "unknown" },
    });
    results.push({ username, status: "added", nickname: user.nickname });
    if (user.telegramId && user.id !== invitedBy) {
      notifyAdded(user.telegramId, event.title, event.code);
    }
  }
  return results;
}

// Вызывается при входе через Telegram: превращает приглашения в участие.
export async function applyInvites(userId: string, username: string | null) {
  if (!username) return 0;
  const invites = await prisma.eventInvite.findMany({
    where: { telegramUsername: username },
    select: { id: true, eventId: true },
  });
  for (const inv of invites) {
    await prisma.participant.upsert({
      where: { eventId_userId: { eventId: inv.eventId, userId } },
      create: { eventId: inv.eventId, userId, attending: "unknown" },
      update: {},
    });
  }
  if (invites.length) {
    await prisma.eventInvite.deleteMany({ where: { id: { in: invites.map((i) => i.id) } } });
  }
  return invites.length;
}

function notifyAdded(telegramId: string, title: string, code: string | null) {
  if (!isTelegramConfigured()) return;
  const url = process.env.APP_URL ? `\n\n${process.env.APP_URL}` : "";
  const num = code ? ` (№ ${code})` : "";
  tg("sendMessage", {
    chat_id: telegramId,
    text: `Тебя добавили в тусовку «${title}»${num}. Она уже в твоём списке на сайте.${url}`,
  }).catch(() => {
    // человек мог не запускать бота или заблокировать его — это не ошибка
  });
}
