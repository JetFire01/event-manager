// Раздел «Мои вещи» и команда бота /things: всё, что участник обещал взять или купить
// (разделы «Вещи» и «Еда и покупки»). Четыре группы: «Взять» отмечается «упаковано»,
// «Купить» (вещи), «Продукты» и «Алкоголь» (где покупаю я) — «куплено».
// «Упаковано» — заявка "packed" участника на позицию (Claim); «куплено» — отметка `bought`
// в данных позиции, та же, что «Купил» в «Еде и покупках» (isBought в items.ts).
import { gearList } from "./gear.ts";
import { drinkList, purchases } from "./food.ts";

export const PACKED = "packed";

type Lang = "ru" | "en";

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

export type PackGroup = "take" | "buy" | "food" | "alcohol";
export const PACK_GROUPS: PackGroup[] = ["take", "buy", "food", "alcohol"];

export interface PackItem {
  id: string; // позиция (BlockItem)
  blockId: string;
  name: string;
  group: PackGroup; // взять своё, купить вещь, продукты, алкоголь
  bought: boolean; // уже куплено (у «Взять» — всегда false)
  everyone: boolean; // «каждый берёт своё»
  amount: string; // «× 2», «2 л» — или пусто
  cost: number; // вписанная цена; нет цены — при отметке «куплено» сайт её спросит
  packedClaimId: string | null;
  data: Record<string, unknown>; // данные позиции — для отметки «куплено»
}

// «Купить», продукты и алкоголь отмечаются «куплено», «Взять» — «упаковано».
export const isShopping = (i: PackItem) => i.group !== "take";
export const isDone = (i: PackItem) => (isShopping(i) ? i.bought : !!i.packedClaimId);

// Сколько упаковано (из «Взять») и сколько куплено (из «Купить», «Продуктов» и «Алкоголя»).
export function packCounts(list: PackItem[]) {
  const pack = list.filter((i) => !isShopping(i));
  const shop = list.filter(isShopping);
  return {
    packed: pack.filter(isDone).length,
    toPack: pack.length,
    bought: shop.filter(isDone).length,
    toBuy: shop.length,
  };
}

export function packingList(event: PackingEvent, userId: string, lang: Lang = "ru"): PackItem[] {
  const claims = new Map(event.blocks.flatMap((b) => b.items.map((item) => [item.id, item.claims] as const)));
  const packedClaimId = (itemId: string) =>
    claims.get(itemId)?.find((c) => c.claimType === PACKED && c.user.id === userId)?.id ?? null;

  const take: PackItem[] = [];
  const buy: PackItem[] = [];
  for (const g of gearList(event)) {
    const base = {
      id: g.id,
      blockId: g.blockId,
      name: g.name,
      cost: typeof g.data.cost === "number" && Number.isFinite(g.data.cost) ? g.data.cost : 0,
      packedClaimId: packedClaimId(g.id),
      data: g.data,
    };
    const quantity = typeof g.data.quantity === "string" ? g.data.quantity.trim() : "";
    const mine = g.bringers.find((b) => b.userId === userId);
    if (g.buy && g.buyerId === userId) {
      buy.push({ ...base, group: "buy", bought: g.bought, everyone: false, amount: quantity });
    } else if (mine) {
      take.push({ ...base, group: "take", bought: false, everyone: false, amount: mine.count > 1 ? `× ${mine.count}` : "" });
    } else if (g.forEveryone && !g.buy) {
      take.push({ ...base, group: "take", bought: false, everyone: true, amount: "" });
    }
  }
  const shopping = (group: "food" | "alcohol") => (p: {
    id: string;
    blockId: string;
    name: string;
    quantity: string;
    cost: number;
    bought: boolean;
    data: Record<string, unknown>;
  }): PackItem => ({
    id: p.id,
    blockId: p.blockId,
    name: p.name,
    group,
    bought: p.bought,
    everyone: false,
    amount: p.quantity.trim(),
    cost: p.cost,
    packedClaimId: null,
    data: p.data,
  });
  const food = purchases(event, lang).filter((p) => p.buyerId === userId).map(shopping("food"));
  const alcohol = drinkList(event, userId, lang).filter((d) => d.buyerId === userId).map(shopping("alcohol"));
  return [...take, ...buy, ...food, ...alcohol];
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

// Сообщение бота для /things: список с отметками и кнопки (pack:<позиция>): у «Взять» кнопка
// ставит «упаковано», у остального — «куплено».
export function packingMessage(
  event: { id: string; title: string; dates: string },
  list: PackItem[],
  appUrl?: string
): PackingMessage {
  const mark = (i: PackItem) => (isDone(i) ? "✅" : "▫️");
  const line = (i: PackItem) => `${mark(i)} ${packLabel(i)}${i.everyone ? EACH_OWN : ""}`;

  const lines = [`🎒 «${event.title}»${event.dates ? ` · ${event.dates}` : ""}`, ""];
  if (!list.length) {
    lines.push("За тобой в этой тусовке больше ничего нет.");
  } else {
    for (const group of PACK_GROUPS) {
      const rows = list.filter((i) => i.group === group);
      if (rows.length) lines.push(`${GROUP_TITLES[group]}:`, ...rows.map(line), "");
    }
    const c = packCounts(list);
    const packDone = c.packed === c.toPack;
    const buyDone = c.bought === c.toBuy;
    if (packDone && buyDone) {
      lines.push(c.toPack && c.toBuy ? "Всё упаковано и куплено 👍" : c.toPack ? "Всё упаковано 👍" : "Всё куплено 👍");
    } else {
      const counts = [
        c.toPack ? `Упаковано ${c.packed} из ${c.toPack}` : "",
        c.toBuy ? `${c.toPack ? "куплено" : "Куплено"} ${c.bought} из ${c.toBuy}` : "",
      ].filter(Boolean);
      lines.push(`${counts.join(" · ")}. Нажимай на строки ниже, чтобы отметить.`);
    }
  }
  if (appUrl) lines.push(`${appUrl.replace(/\/$/, "")}/event/${event.id}/packing`);
  let text = lines.join("\n");
  if (text.length > MAX_TEXT) text = `${text.slice(0, MAX_TEXT)}…`;

  const keyboard = list.slice(0, MAX_BUTTONS).map((i) => [
    { text: `${mark(i)} ${packLabel(i)}`.slice(0, 60), callback_data: `pack:${i.id}` },
  ]);
  return { text, keyboard };
}

const GROUP_TITLES: Record<PackGroup, string> = {
  take: "Взять",
  buy: "Купить",
  food: "Продукты",
  alcohol: "Алкоголь",
};

// Напоминание накануне: только неупакованное из «Взять» и некупленное из остального.
// null — всё готово (или ничего не обещано).
export function packReminderText(event: { id: string; title: string }, list: PackItem[], appUrl?: string): string | null {
  const left = list.filter((i) => !isDone(i));
  if (!left.length) return null;
  const toTake = left.filter((i) => !isShopping(i));
  const toBuy = left.filter(isShopping);
  const lines = [`Завтра — «${event.title}». Проверь, всё ли собрано.`, ""];
  if (toTake.length) lines.push("Не забудь взять:", ...toTake.map((i) => `• ${packLabel(i)}${i.everyone ? EACH_OWN : ""}`), "");
  if (toBuy.length) lines.push("Ещё купить:", ...toBuy.map((i) => `• ${packLabel(i)}`), "");
  const link = appUrl ? `\n${appUrl.replace(/\/$/, "")}/event/${event.id}/packing` : "";
  lines.push(`Упакованное и купленное отмечай командой /things или на сайте.${link}`);
  return lines.join("\n");
}
