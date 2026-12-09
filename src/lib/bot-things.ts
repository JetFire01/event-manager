// Команда бота /things («мои вещи»): что взять и купить на ближайшие тусовки, с кнопками
// «упаковано» (вещи) и «куплено» (продукты, алкоголь) — те же отметки, что в разделе «Мои вещи»
// на сайте.
import { prisma } from "@/lib/db";
import { touchEvent } from "@/lib/activity";
import { ARCHIVED_ERROR } from "@/lib/event-access";
import { EVENT_DETAILS, loadEvent, type DetailedEvent } from "@/lib/event-load";
import { eventEnd, eventStart, localDay } from "@/lib/lifecycle";
import { formatDateRange } from "@/lib/overview";
import { PACKED, isShopping, packingList, packingMessage } from "@/lib/packing";
import { tg, type TgUser } from "@/lib/telegram";

export const PACK_PREFIX = "pack:";

interface CallbackQuery {
  id: string;
  from: TgUser;
  message?: { message_id: number; chat: { id: number } };
  data?: string;
}

function appUrlLine(): string {
  const url = process.env.APP_URL;
  return url ? `\n\n${url}` : "";
}

function userByTelegram(from: TgUser) {
  return prisma.user.findUnique({ where: { telegramId: String(from.id) }, select: { id: true } });
}

function render(event: DetailedEvent, userId: string) {
  const list = packingList(event, userId);
  const start = eventStart(event);
  const dates = start ? formatDateRange(start, eventEnd(event), "ru") : "";
  const message = packingMessage({ id: event.id, title: event.title, dates }, list, process.env.APP_URL);
  return {
    list,
    params: {
      text: message.text,
      reply_markup: { inline_keyboard: message.keyboard },
      link_preview_options: { is_disabled: true },
    },
  };
}

// По сообщению на каждую предстоящую тусовку (не в архиве, ещё не закончилась или без дат),
// куда человек едет или ещё не ответил.
export async function sendThings(chatId: number, from: TgUser) {
  const say = (text: string) => tg("sendMessage", { chat_id: chatId, text });
  const user = await userByTelegram(from);
  if (!user) {
    await say("Сначала войди на сайте через Telegram — тогда я покажу, что тебе взять." + appUrlLine());
    return;
  }
  const today = localDay(new Date());
  const events = (
    await prisma.event.findMany({
      where: { archivedAt: null, participants: { some: { userId: user.id, attending: { not: "no" } } } },
      include: EVENT_DETAILS,
    })
  )
    .map((event) => ({ event, start: eventStart(event), end: eventEnd(event) }))
    .filter((e) => !e.end || e.end >= today)
    .sort((a, b) => (a.start || "9999").localeCompare(b.start || "9999"));
  if (!events.length) {
    await say("Предстоящих тусовок у тебя нет.");
    return;
  }
  let sent = 0;
  for (const { event } of events) {
    const { list, params } = render(event, user.id);
    if (!list.length) continue;
    await tg("sendMessage", { chat_id: chatId, ...params });
    sent++;
  }
  if (!sent) {
    await say(
      "В ближайших тусовках за тобой пока ничего нет: вещи выбирают в разделе «Вещи», " +
        "покупки — в «Еде и покупках»." + appUrlLine()
    );
  }
}

// Кнопка под сообщением /things: ставит или снимает отметку «упаковано» (у «Купить», продуктов и алкоголя —
// «куплено») и обновляет сообщение.
export async function handlePackCallback(q: CallbackQuery) {
  const answer = (text?: string) =>
    tg("answerCallbackQuery", { callback_query_id: q.id, ...(text && { text }) });
  const itemId = (q.data ?? "").slice(PACK_PREFIX.length);
  const [user, item] = await Promise.all([
    userByTelegram(q.from),
    prisma.blockItem.findUnique({ where: { id: itemId }, select: { block: { select: { eventId: true } } } }),
  ]);
  const event = item && (await loadEvent(item.block.eventId));
  if (!user || !event || !event.participants.some((p) => p.user.id === user.id)) {
    await answer("Этой вещи уже нет");
    return;
  }
  if (event.archivedAt) {
    await answer(ARCHIVED_ERROR);
    return;
  }
  const mine = packingList(event, user.id).find((i) => i.id === itemId);
  if (!mine) {
    await answer("Этой вещи больше нет в твоём списке");
  } else if (isShopping(mine)) {
    // Как на сайте: снятая отметка — bought: false, цена остаётся. Цену в боте не спрашиваем.
    const data = { ...mine.data, bought: !mine.bought };
    await prisma.$transaction([
      prisma.blockItem.update({ where: { id: itemId }, data: { data: JSON.stringify(data) } }),
      touchEvent(event.id),
    ]);
    await answer(mine.bought ? "Отметка снята" : "Куплено ✅");
  } else if (mine.packedClaimId) {
    await prisma.$transaction([prisma.claim.deleteMany({ where: { id: mine.packedClaimId } }), touchEvent(event.id)]);
    await answer("Отметка снята");
  } else {
    await prisma.claim.upsert({
      where: { blockItemId_userId_claimType: { blockItemId: itemId, userId: user.id, claimType: PACKED } },
      create: { blockItemId: itemId, userId: user.id, claimType: PACKED },
      update: {},
    });
    await answer("Упаковано ✅");
  }

  const fresh = await loadEvent(event.id);
  if (!q.message || !fresh) return;
  await tg("editMessageText", {
    chat_id: q.message.chat.id,
    message_id: q.message.message_id,
    ...render(fresh, user.id).params,
  }).catch(() => {
    // сообщение не изменилось или слишком старое — не страшно
  });
}
