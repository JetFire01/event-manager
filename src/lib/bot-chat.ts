// Общий чат компании в Telegram. Участник тусовки подключает её командой /link <номер>,
// /unlink — отключает, /summary — сводка. Сам бот присылает туда сводку за 3 дня до начала
// и «кто кому переводит» на следующий день после окончания (src/lib/lifecycle-jobs.ts).
import { prisma } from "@/lib/db";
import { normalizeCode } from "@/lib/event-access";
import { EVENT_DETAILS, type DetailedEvent } from "@/lib/event-load";
import { chatSummaryText } from "@/lib/chat-summary";
import { rateLimit } from "@/lib/rate-limit";
import { settle } from "@/lib/settlement";
import { tg, type TgUser } from "@/lib/telegram";

export interface ChatMemberUpdate {
  chat: { id: number; type: string };
  old_chat_member: { status: string };
  new_chat_member: { status: string };
}

const HOW_TO_LINK = "Номер тусовки — в разделе «Обзор» на сайте.";

export function sendToChat(chatId: number | string, text: string) {
  return tg("sendMessage", { chat_id: chatId, text, link_preview_options: { is_disabled: true } });
}

export function summaryFor(event: DetailedEvent): string {
  return chatSummaryText(event, settle(event, event.transfers).pending, process.env.APP_URL);
}

// Подключение чата — служебная настройка, «последнюю активность» тусовки не сдвигает.
async function setChat(events: { id: string; updatedAt: Date }[], chatId: string | null) {
  for (const e of events) {
    await prisma.event.update({ where: { id: e.id }, data: { chatId, updatedAt: e.updatedAt } });
  }
}

async function unlinkChat(chatId: string) {
  await setChat(await prisma.event.findMany({ where: { chatId }, select: { id: true, updatedAt: true } }), null);
}

function userByTelegram(from: TgUser | undefined) {
  return from
    ? prisma.user.findUnique({ where: { telegramId: String(from.id) }, select: { id: true } })
    : Promise.resolve(null);
}

export async function handleLink(chatId: number, from: TgUser | undefined, args: string) {
  const say = (text: string) => sendToChat(chatId, text);
  const code = normalizeCode(args);
  if (!code) {
    await say(`Отправьте номер тусовки: /link 482913. ${HOW_TO_LINK}`);
    return;
  }
  // Номер из 6 цифр можно перебирать — ограничиваем попытки.
  if (from && !rateLimit(`botlink:${from.id}`, 15, 15 * 60 * 1000)) {
    await say("Слишком много попыток, попробуйте через 15 минут.");
    return;
  }
  const user = await userByTelegram(from);
  const event = user
    ? await prisma.event.findUnique({
        where: { code },
        select: {
          id: true,
          title: true,
          chatId: true,
          archivedAt: true,
          updatedAt: true,
          participants: { where: { userId: user.id }, select: { id: true } },
        },
      })
    : null;
  if (!event || !event.participants.length) {
    await say(
      "Не получилось: тусовки с таким номером нет или вы в ней не участвуете. " +
        "Подключить чат может участник тусовки, который входил на сайт через Telegram."
    );
    return;
  }
  if (event.archivedAt) {
    await say(`Тусовка «${event.title}» в архиве — подключать её уже незачем.`);
    return;
  }
  if (event.chatId !== String(chatId)) await setChat([event], String(chatId));
  await say(
    `Готово: тусовка «${event.title}» подключена к этому чату. За 3 дня до начала я пришлю сюда ` +
      "сводку, а после окончания — кто кому переводит. Сводка в любой момент — /summary."
  );
}

export async function handleUnlink(chatId: number, from: TgUser | undefined, args: string) {
  const say = (text: string) => sendToChat(chatId, text);
  const code = args ? normalizeCode(args) : null;
  if (args && !code) {
    await say("Номер тусовки — 6 цифр: /unlink 482913. Без номера отключатся все ваши тусовки.");
    return;
  }
  const user = await userByTelegram(from);
  const events = user
    ? await prisma.event.findMany({
        where: { chatId: String(chatId), ...(code && { code }), participants: { some: { userId: user.id } } },
        select: { id: true, title: true, updatedAt: true },
      })
    : [];
  if (!events.length) {
    await say(
      code
        ? "Эта тусовка не подключена к чату или вы в ней не участвуете."
        : "К этому чату не подключено тусовок, в которых вы участвуете."
    );
    return;
  }
  await setChat(events, null);
  const titles = events.map((e) => `«${e.title}»`).join(", ");
  await say(events.length === 1 ? `Тусовка ${titles} отключена от этого чата.` : `Отключены от этого чата: ${titles}.`);
}

export async function handleSummary(chatId: number) {
  const events = await prisma.event.findMany({
    where: { chatId: String(chatId), archivedAt: null },
    include: EVENT_DETAILS,
  });
  if (!events.length) {
    await sendToChat(
      chatId,
      `К этому чату не подключена ни одна тусовка. Участник тусовки может подключить её: /link <номер>. ${HOW_TO_LINK}`
    );
    return;
  }
  for (const event of events) await sendToChat(chatId, summaryFor(event));
}

// Бота добавили в группу — объясняем, что делать; удалили — отключаем чат от тусовок.
export async function handleMembership(update: ChatMemberUpdate) {
  if (update.chat.type !== "group" && update.chat.type !== "supergroup") return;
  const inChat = (status: string) => status === "member" || status === "administrator";
  const before = update.old_chat_member.status;
  const now = update.new_chat_member.status;
  if (!inChat(before) && inChat(now)) {
    await sendToChat(
      update.chat.id,
      "Привет! Я бот Tusovka. Могу присылать сюда сводку по тусовке: кто едет, чего не хватает, " +
        `кто кому переводит. Чтобы подключить тусовку, участник отправляет /link <номер>. ${HOW_TO_LINK}`
    );
  } else if (now === "left" || now === "kicked") {
    await unlinkChat(String(update.chat.id));
  }
}

// Группа стала супергруппой — у чата новый номер.
export async function handleMigration(from: number, to: number) {
  await setChat(
    await prisma.event.findMany({ where: { chatId: String(from) }, select: { id: true, updatedAt: true } }),
    String(to)
  );
}

// Сообщение от фоновой задачи. Бота удалили из чата (403) — отключаем чат.
export async function postToChat(chatId: string, text: string) {
  try {
    await sendToChat(chatId, text);
  } catch (err) {
    if ((err as { code?: number }).code === 403) await unlinkChat(chatId);
    else console.error("[chat]", err);
  }
}
