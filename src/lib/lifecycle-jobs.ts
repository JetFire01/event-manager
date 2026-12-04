// Раз в час: архивирует закончившиеся тусовки и рассылает напоминания о долгах.
import { prisma } from "@/lib/db";
import { isTelegramConfigured, tg } from "@/lib/telegram";
import { archiveDue, eventEnd, localDay, reminderDue, reminderText } from "@/lib/lifecycle";
import { settle } from "@/lib/settlement";

const CHECK_EVERY_MS = Number(process.env.LIFECYCLE_CHECK_MS) || 60 * 60 * 1000;
const FIRST_CHECK_MS = Number(process.env.LIFECYCLE_FIRST_CHECK_MS) || 60_000;

export async function runLifecycle(now = new Date()) {
  const today = localDay(now);
  // Напоминания — только с настоящего сервера: dev-сервер на Mac работает с тем же ботом,
  // но с другой базой, и писал бы людям про тестовые тусовки.
  const reminders = process.env.NODE_ENV === "production" && isTelegramConfigured();
  const events = await prisma.event.findMany({
    where: { OR: [{ archivedAt: null, keepActive: false }, { debtReminderSentAt: null }] },
    select: {
      id: true,
      title: true,
      startDate: true,
      endDate: true,
      archivedAt: true,
      keepActive: true,
      debtReminderSentAt: true,
      updatedAt: true,
      blocks: { where: { type: "date_place" }, select: { type: true, config: true } },
    },
  });
  for (const event of events) {
    const end = eventEnd(event);
    if (!end) continue;
    if (reminders && !event.debtReminderSentAt && reminderDue(end, today)) {
      // Сначала отметка, потом рассылка: при сбое лучше не напомнить, чем напомнить дважды.
      // updatedAt не трогаем — это не активность участников (сортировка в админке).
      await prisma.event.update({
        where: { id: event.id },
        data: { debtReminderSentAt: now, updatedAt: event.updatedAt },
      });
      await remindDebtors(event.id).catch((err) => console.error("[reminders]", err));
    }
    if (!event.archivedAt && !event.keepActive && archiveDue(end, today)) {
      await prisma.event.update({ where: { id: event.id }, data: { archivedAt: now, updatedAt: event.updatedAt } });
    }
  }
}

async function remindDebtors(eventId: string) {
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    include: {
      blocks: { include: { items: { include: { claims: { include: { user: { select: { id: true, nickname: true } } } } } } } },
      participants: { include: { user: { select: { id: true, nickname: true, telegramId: true } }, surveyResponses: true } },
      purchases: { include: { buyer: { select: { id: true, nickname: true } } } },
      transfers: { select: { id: true, fromUserId: true, toUserId: true, amount: true } },
    },
  });
  if (!event) return;
  const { pending } = settle(event, event.transfers);
  const nickname = new Map(event.participants.map((p) => [p.user.id, p.user.nickname]));
  for (const p of event.participants) {
    const text = reminderText(p.user.id, pending, nickname, event, process.env.APP_URL);
    if (!text || !p.user.telegramId) continue;
    await tg("sendMessage", { chat_id: p.user.telegramId, text }).catch(() => {
      // человек мог не запускать бота или заблокировать его — это не ошибка
    });
  }
}

export function startLifecycle() {
  const run = () => void runLifecycle().catch((err) => console.error("[lifecycle]", err));
  setTimeout(run, FIRST_CHECK_MS).unref();
  setInterval(run, CHECK_EVERY_MS).unref();
}
