// Раздел «Мои вещи» и команда бота /things: всё, что участник обещал взять или купить
// (разделы «Вещи» и «Еда и покупки»), с отметками «упаковано». Только чтение.
// Отметка — заявка "packed" участника на позицию (Claim), её ставят и снимают как остальные.
import { gearList } from "./gear.ts";
import { purchases } from "./food.ts";

export const PACKED = "packed";

interface Claim {
  id: string;
  claimType: string;
  data: string;
  user: { id: string; nickname: string };
}
export interface PackingEvent {
  startDate?: string | null;
  endDate?: string | null;
  blocks: {
    id: string;
    type: string;
    config: string;
    items: { id: string; name: string; data: string; claims: Claim[] }[];
  }[];
  participants: {
    attending: string;
    user: { id: string; nickname: string };
    surveyResponses: { blockId: string; response: string }[];
  }[];
}

export interface PackItem {
  id: string; // позиция (BlockItem)
  name: string;
  section: "items" | "food";
  buy: boolean; // купить (иначе — взять своё)
  bought: boolean; // уже куплено (для покупок)
  everyone: boolean; // «каждый берёт своё»
  amount: string; // «× 2», «2 л» — или пусто
  packedClaimId: string | null;
}

export function packingList(event: PackingEvent, userId: string): PackItem[] {
  const claims = new Map(event.blocks.flatMap((b) => b.items.map((item) => [item.id, item.claims] as const)));
  const packedClaimId = (itemId: string) =>
    claims.get(itemId)?.find((c) => c.claimType === PACKED && c.user.id === userId)?.id ?? null;

  const bring: PackItem[] = [];
  const buy: PackItem[] = [];
  for (const g of gearList(event)) {
    const base = { id: g.id, name: g.name, section: "items" as const, packedClaimId: packedClaimId(g.id) };
    const quantity = typeof g.data.quantity === "string" ? g.data.quantity.trim() : "";
    const mine = g.bringers.find((b) => b.userId === userId);
    if (g.buy && g.buyerId === userId) {
      // Купленное в «Вещах» отмечается сразу покупателем — осталось взять с собой.
      buy.push({ ...base, buy: true, bought: true, everyone: false, amount: quantity });
    } else if (mine) {
      bring.push({ ...base, buy: false, bought: false, everyone: false, amount: mine.count > 1 ? `× ${mine.count}` : "" });
    } else if (g.forEveryone && !g.buy) {
      bring.push({ ...base, buy: false, bought: false, everyone: true, amount: "" });
    }
  }
  for (const p of purchases(event)) {
    if (p.buyerId !== userId) continue;
    buy.push({
      id: p.id,
      name: p.name,
      section: "food",
      buy: true,
      bought: p.bought,
      everyone: false,
      amount: p.quantity.trim(),
      packedClaimId: packedClaimId(p.id),
    });
  }
  return [...bring, ...buy];
}

// Строка для бота и напоминаний: «Котелок × 2», «Хлеб — 2 буханки».
export function packLabel(item: PackItem): string {
  if (!item.amount) return item.name;
  return item.amount.startsWith("×") ? `${item.name} ${item.amount}` : `${item.name} — ${item.amount}`;
}

const EACH_OWN = " (у каждого своё)";
const MAX_BUTTONS = 90; // у Telegram ограничение на размер клавиатуры
const MAX_TEXT = 3900; // и на длину сообщения (4096)

export interface PackingMessage {
  text: string;
  keyboard: { text: string; callback_data: string }[][];
}

// Сообщение бота для /things: список с отметками и кнопки «упаковано» (pack:<позиция>).
export function packingMessage(
  event: { id: string; title: string; dates: string },
  list: PackItem[],
  appUrl?: string
): PackingMessage {
  const mark = (i: PackItem) => (i.packedClaimId ? "✅" : "▫️");
  const line = (i: PackItem) =>
    `${mark(i)} ${packLabel(i)}${i.everyone ? EACH_OWN : ""}${i.buy && !i.bought ? " (не куплено)" : ""}`;
  const take = list.filter((i) => !i.buy);
  const buy = list.filter((i) => i.buy);
  const packed = list.filter((i) => i.packedClaimId).length;

  const lines = [`🎒 «${event.title}»${event.dates ? ` · ${event.dates}` : ""}`, ""];
  if (!list.length) {
    lines.push("За тобой в этой тусовке больше ничего нет.");
  } else {
    if (take.length) lines.push("Взять:", ...take.map(line), "");
    if (buy.length) lines.push("Купить:", ...buy.map(line), "");
    lines.push(
      packed === list.length
        ? "Всё упаковано 👍"
        : `Упаковано ${packed} из ${list.length}. Нажимай на вещи ниже, чтобы отметить.`
    );
  }
  if (appUrl) lines.push(`${appUrl.replace(/\/$/, "")}/event/${event.id}/packing`);
  let text = lines.join("\n");
  if (text.length > MAX_TEXT) text = `${text.slice(0, MAX_TEXT)}…`;

  const keyboard = list.slice(0, MAX_BUTTONS).map((i) => [
    { text: `${mark(i)} ${packLabel(i)}`.slice(0, 60), callback_data: `pack:${i.id}` },
  ]);
  return { text, keyboard };
}

// Напоминание накануне: только неупакованное. null — всё собрано (или ничего не обещано).
export function packReminderText(event: { id: string; title: string }, list: PackItem[], appUrl?: string): string | null {
  const left = list.filter((i) => !i.packedClaimId);
  if (!left.length) return null;
  const toBuy = left.filter((i) => i.buy && !i.bought);
  const toTake = left.filter((i) => !(i.buy && !i.bought));
  const lines = [`Завтра — «${event.title}». Проверь, всё ли собрано.`, ""];
  if (toTake.length) lines.push("Не забудь взять:", ...toTake.map((i) => `• ${packLabel(i)}${i.everyone ? EACH_OWN : ""}`), "");
  if (toBuy.length) lines.push("Ещё купить:", ...toBuy.map((i) => `• ${packLabel(i)}`), "");
  const link = appUrl ? `\n${appUrl.replace(/\/$/, "")}/event/${event.id}/packing` : "";
  lines.push(`Упакованное отмечай командой /things или на сайте.${link}`);
  return lines.join("\n");
}
