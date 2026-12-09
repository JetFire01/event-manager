// Раздел «Еда и покупки»: меню по дням, алкоголь и список покупок. Только чтение.
// Блюда меню — позиции блока menu с { dayIndex, meal }: день считается от начала тусовки.
import { drinks } from "./alcohol.ts";
import { getAvailableMeals, type Meal } from "./blocks.ts";
import { addDays, eventDates, type PresenceEvent } from "./presence.ts";
import { formatAlcoholQuantity, formatPurchaseQuantity } from "./quantity.ts";
import { isBought } from "./items.ts";

type Lang = "ru" | "en";

interface Item {
  id: string;
  name: string;
  data: string;
}
export interface FoodEvent extends PresenceEvent {
  blocks: (PresenceEvent["blocks"][number] & { items: Item[] })[];
}

export const MEALS: Meal[] = ["breakfast", "lunch", "dinner"];

export interface Dish {
  id: string;
  name: string;
  notes: string;
  data: Record<string, unknown>;
}

export interface MenuDay {
  index: number;
  date: string;
  meals: Meal[]; // какие приёмы пищи есть в этот день
  dishes: Partial<Record<Meal, Dish[]>>;
}

export interface MenuWeek {
  start: string;
  end: string;
  days: MenuDay[];
}

export interface Purchase {
  id: string;
  blockId: string;
  name: string;
  quantity: string; // для показа: «6 кг» или старый текст
  source: string;
  notes: string;
  cost: number;
  buyerId: string;
  buyer: string;
  bought: boolean;
  data: Record<string, unknown>;
}

function parse(json: string): Record<string, unknown> {
  try {
    const value = JSON.parse(json);
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

export function buildMenu(event: FoodEvent): MenuWeek[] {
  const range = eventDates(event);
  if (!range) return [];
  const config = parse(event.blocks.find((b) => b.type === "date_place")?.config ?? "{}");
  const dates: string[] = [];
  for (let d = range.start; d <= range.end && dates.length < 366; d = addDays(d, 1)) dates.push(d);

  const menu = event.blocks.find((b) => b.type === "menu");
  const cells = new Map<string, Dish[]>();
  for (const item of menu?.items ?? []) {
    const data = parse(item.data);
    if (typeof data.dayIndex !== "number" || !MEALS.includes(data.meal as Meal)) continue;
    const key = `${data.dayIndex}:${data.meal}`;
    cells.set(key, [...(cells.get(key) ?? []), { id: item.id, name: item.name, notes: str(data.notes), data }]);
  }

  const days: MenuDay[] = dates.map((date, index) => {
    const meals = getAvailableMeals(str(config.startTime) || undefined, str(config.endTime) || undefined, index, dates.length);
    const dishes: MenuDay["dishes"] = {};
    for (const meal of MEALS) {
      const list = cells.get(`${index}:${meal}`);
      if (list) dishes[meal] = list;
    }
    return { index, date, meals, dishes };
  });

  // Недели с понедельника по воскресенье.
  const weeks: MenuWeek[] = [];
  for (const day of days) {
    const monday = new Date(`${day.date}T00:00:00Z`).getUTCDay() === 1;
    if (!weeks.length || monday) weeks.push({ start: day.date, end: day.date, days: [] });
    const week = weeks[weeks.length - 1];
    week.days.push(day);
    week.end = day.date;
  }
  return weeks;
}

type People = { participants: { user: { id: string; nickname: string } }[] };

export function purchases(event: FoodEvent & People, lang: Lang = "ru"): Purchase[] {
  const names = new Map(event.participants.map((p) => [p.user.id, p.user.nickname]));
  return event.blocks
    .filter((b) => b.type === "food")
    .flatMap((b) =>
      b.items.map((item) => {
        const data = parse(item.data);
        const cost = typeof data.cost === "number" && Number.isFinite(data.cost) ? data.cost : 0;
        const buyerId = str(data.buyerUserId);
        return {
          id: item.id,
          blockId: b.id,
          name: item.name,
          quantity: formatPurchaseQuantity(data, lang),
          source: str(data.source),
          notes: str(data.notes),
          cost,
          buyerId,
          buyer: names.get(buyerId) || str(data.buyerName),
          bought: isBought(data),
          data,
        };
      })
    );
}

export interface Drink {
  id: string;
  blockId: string;
  name: string;
  quantity: string; // для показа: «6 бутылок по 0,75 л», «10 л»
  source: string;
  cost: number;
  buyerId: string;
  buyer: string;
  bought: boolean; // как у покупок: isBought
  drinks: boolean | null; // мой ответ: пью, не пью, не отвечал
  data: Record<string, unknown>;
}

// Напитки всех блоков alcohol (обычно один) и мой ответ «Пью / Не пью» по каждому.
export function drinkList(
  event: FoodEvent & {
    participants: { user: { id: string; nickname: string }; surveyResponses?: { blockId: string; response: string }[] }[];
  },
  me: string,
  lang: Lang
): Drink[] {
  const names = new Map(event.participants.map((p) => [p.user.id, p.user.nickname]));
  const mine = event.participants.find((p) => p.user.id === me)?.surveyResponses ?? [];
  return event.blocks
    .filter((b) => b.type === "alcohol")
    .flatMap((b) => {
      const response = mine.find((r) => r.blockId === b.id);
      const answer = response ? parse(response.response) : undefined;
      return b.items.map((item) => {
        const data = parse(item.data);
        const buyerId = str(data.buyerUserId);
        const cost = typeof data.cost === "number" && Number.isFinite(data.cost) ? data.cost : 0;
        return {
          id: item.id,
          blockId: b.id,
          name: item.name,
          quantity: formatAlcoholQuantity(data, lang),
          source: str(data.source),
          cost,
          buyerId,
          buyer: names.get(buyerId) || str(data.buyerName),
          bought: isBought(data),
          drinks: drinks(answer, item.name),
          data,
        };
      });
    });
}
