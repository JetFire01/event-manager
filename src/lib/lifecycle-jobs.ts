// Раз в час: напоминания перед тусовкой (опросник — за 3 дня, вещи — накануне) и сводка
// в общий чат, после окончания — напоминание о долгах, через 30 дней — архив.
import { prisma } from "@/lib/db";
import { isTelegramConfigured, tg } from "@/lib/telegram";
import {
  archiveDue,
  daysUntil,
  eventEnd,
  eventStart,
  localDay,
  packReminderDue,
  reminderDue,
  reminderText,
  surveyReminderDue,
  surveyReminderText,
  withinHours,
} from "@/lib/lifecycle";
import { settle } from "@/lib/settlement";
import { loadEvent } from "@/lib/event-load";
import { packReminderText, packingList } from "@/lib/packing";
import { chatDebtsText } from "@/lib/chat-summary";
import { postToChat, summaryFor } from "@/lib/bot-chat";

const CHECK_EVERY_MS = Number(process.env.LIFECYCLE_CHECK_MS) || 60 * 60 * 1000;
const FIRST_CHECK_MS = Number(process.env.LIFECYCLE_FIRST_CHECK_MS) || 60_000;

function sendPrivate(telegramId: string, text: string) {
  return tg("sendMessage", { chat_id: telegramId, text, link_preview_options: { is_disabled: true } }).catch(() => {
    // человек мог не запускать бота или заблокировать его — это не ошибка
  });
}

export async function runLifecycle(now = new Date()) {
  const today = localDay(now);
  // Напоминания — только с настоящего сервера: dev-сервер на Mac работает с тем же ботом,
  // но с другой базой, и писал бы людям про тестовые тусовки. И только днём.
  const reminders =
    process.env.NODE_ENV === "production" && isTelegramConfigured() && withinHours(now, process.env.REMINDER_HOURS);
  const events = await prisma.event.findMany({
    where: { archivedAt: null },
    select: {
      id: true,
      startDate: true,
      endDate: true,
      keepActive: true,
      debtReminderSentAt: true,
      surveyReminderFor: true,
      packReminderFor: true,
      updatedAt: true,
      blocks: { where: { type: "date_place" }, select: { type: true, config: true } },
    },
  });
  for (const event of events) {
    const end = eventEnd(event);
    if (!end) continue;
    const start = eventStart(event);
    // Сначала отметка, потом рассылка: при сбое лучше не напомнить, чем напомнить дважды.
    // updatedAt не трогаем — это не активность участников (сортировка в админке).
    const mark = (data: Record<string, unknown>) =>
      prisma.event.update({ where: { id: event.id }, data: { ...data, updatedAt: event.updatedAt } });
    const log = (err: unknown) => console.error("[reminders]", err);
    if (reminders) {
      // Отметка — дата начала: если даты сдвинут, напомним заново.
      if (event.surveyReminderFor !== start && surveyReminderDue(start, today)) {
        await mark({ surveyReminderFor: start });
        await remindSurvey(event.id, daysUntil(start, today)).catch(log);
      }
      if (event.packReminderFor !== start && packReminderDue(start, today)) {
        await mark({ packReminderFor: start });
        await remindPacking(event.id).catch(log);
      }
      if (!event.debtReminderSentAt && reminderDue(end, today)) {
        await mark({ debtReminderSentAt: now });
        await remindDebtors(event.id).catch(log);
      }
    }
    if (!event.keepActive && archiveDue(end, today)) {
      await mark({ archivedAt: now });
    }
  }
}

// Тем, кто едет или не ответил, но опросник не заполнил; в общий чат — сводка.
async function remindSurvey(eventId: string, daysLeft: number) {
  const event = await loadEvent(eventId);
  if (!event) return;
  const text = surveyReminderText(event, daysLeft, process.env.APP_URL);
  for (const p of event.participants) {
    if (p.attending === "no" || p.surveyResponses.length || !p.user.telegramId) continue;
    await sendPrivate(p.user.telegramId, text);
  }
  if (event.chatId) await postToChat(event.chatId, summaryFor(event));
}

// Накануне — каждому, что он ещё не упаковал.
async function remindPacking(eventId: string) {
  const event = await loadEvent(eventId);
  if (!event) return;
  for (const p of event.participants) {
    if (p.attending === "no" || !p.user.telegramId) continue;
    const text = packReminderText(event, packingList(event, p.user.id), process.env.APP_URL);
    if (text) await sendPrivate(p.user.telegramId, text);
  }
}

async function remindDebtors(eventId: string) {
  const event = await loadEvent(eventId);
  if (!event) return;
  const { pending } = settle(event, event.transfers);
  const nickname = new Map(event.participants.map((p) => [p.user.id, p.user.nickname]));
  for (const p of event.participants) {
    const text = reminderText(p.user.id, pending, nickname, event, process.env.APP_URL);
    if (text && p.user.telegramId) await sendPrivate(p.user.telegramId, text);
  }
  const chatText = event.chatId && chatDebtsText(event, pending, process.env.APP_URL);
  if (event.chatId && chatText) await postToChat(event.chatId, chatText);
}

export function startLifecycle() {
  const run = () => void runLifecycle().catch((err) => console.error("[lifecycle]", err));
  setTimeout(run, FIRST_CHECK_MS).unref();
  setInterval(run, CHECK_EVERY_MS).unref();
}
