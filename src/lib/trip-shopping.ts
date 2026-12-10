// «Сгенерировать список» в «Еде и покупках»: что докупить на всю поездку по меню.
// - Блюда из справочника считаются здесь, как в «Списке покупок на один день»: продукты на
//   человека × сколько людей на месте в день блюда (`buildPresence`); блюдо дважды — дважды.
// - Продукты для остальных блюд подбирает ИИ (сервер, /ai-shopping-list) и присылает их уже
//   на всех; здесь они только разбираются и складываются с остальными.
// - Из итога вычитается то, что уже есть в «Общем списке покупок»: предлагается только недостающее.
// Без сервера и базы — чтобы считать и проверять в тестах.
import { buildMenu, MEALS, type FoodEvent } from "./food.ts";
import { buildPresence } from "./presence.ts";
import { formatDayAmount, nameKey, type DayShoppingRow, type Ingredient } from "./day-shopping.ts";

// Одна подача блюда: в какой день, на какой приём пищи и сколько людей в этот день на месте.
export interface Serving {
  dish: string;
  date: string; // "" — у тусовки нет дат
  meal: string;
  people: number;
}

export interface Need extends DayShoppingRow {
  have?: number; // часть уже есть в общем списке покупок (в той же единице)
}

export interface SuggestedItem {
  name: string;
  quantity: string;
  notes: string;
}

const parse = (raw: string): Record<string, unknown> => {
  try {
    const value = JSON.parse(raw);
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
};

// Подачи блюд меню по дням. Без дат меню по дням не разложить — каждое блюдо на всех, кто едет.
export function menuServings(event: FoodEvent): Serving[] {
  const days = buildMenu(event).flatMap((w) => w.days);
  if (days.length) {
    const people = new Map((buildPresence(event)?.days ?? []).map((d) => [d.date, d.present.length]));
    return days.flatMap((day) =>
      MEALS.flatMap((meal) =>
        (day.dishes[meal] ?? []).map((d) => ({ dish: d.name.trim(), date: day.date, meal, people: people.get(day.date) ?? 0 }))
      )
    ).filter((s) => s.dish);
  }
  const going = event.participants.filter((p) => p.attending === "yes").length;
  const menu = event.blocks.find((b) => b.type === "menu");
  return (menu?.items ?? [])
    .map((item) => {
      const meal = parse(item.data).meal;
      return { dish: item.name.trim(), date: "", meal: typeof meal === "string" ? meal : "", people: going };
    })
    .filter((s) => s.dish);
}

// Единицы приводятся к г / мл / шт, чтобы складывать и вычитать: «1,5 кг» → 1500 г.
const UNITS: [RegExp, string, number][] = [
  [/^(кг|кило|килограмм(а|ов)?|kg)$/, "г", 1000],
  [/^(г|гр|грамм(а|ов)?|g)$/, "г", 1],
  [/^(л|литр(а|ов)?|l)$/, "мл", 1000],
  [/^(мл|ml)$/, "мл", 1],
  [/^(шт|штук(а|и)?|pcs|pc)$/, "шт", 1],
];

function normalize(amount: number, unit: string): { amount: number; unit: string } {
  const word = unit.trim().toLowerCase().replace(/\.$/, "");
  const known = UNITS.find(([re]) => re.test(word));
  return known ? { amount: amount * known[2], unit: known[1] } : { amount, unit: word };
}

// «2 кг», «500г», «12 шт», «3 упак» → число и единица; не число («по вкусу») — null.
export function parseAmount(text: string): { amount: number; unit: string } | null {
  const match = text.trim().match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
  if (!match) return null;
  const value = Number(match[1].replace(",", "."));
  if (!Number.isFinite(value) || value <= 0) return null;
  return normalize(value, match[2]);
}

// Копит продукты: одинаковые (без учёта регистра) с одной единицей складываются, рядом —
// для каких блюд.
export class NeedList {
  private rows = new Map<string, Need>();

  add(product: string, quantity: string, dishes: string[], people = 1, unit = "") {
    const name = product.trim();
    if (!name) return;
    const parsed = parseAmount(unit ? `${quantity} ${unit}` : quantity);
    const amount = parsed ? parsed.amount * people : null;
    const text = parsed ? "" : [quantity.trim(), unit.trim()].filter(Boolean).join(" ");
    const key = `${nameKey(name)}|${parsed ? parsed.unit : `text:${nameKey(text)}`}`;
    const row = this.rows.get(key);
    if (!row) this.rows.set(key, { product: name, amount, text, unit: parsed?.unit ?? "", dishes: [] });
    else if (amount !== null && row.amount !== null) row.amount += amount;
    const target = this.rows.get(key)!;
    // Блюдо, записанное в меню по-разному («гречка» и «Гречка»), — одно.
    for (const dish of dishes) if (!target.dishes.some((d) => nameKey(d) === nameKey(dish))) target.dishes.push(dish);
  }

  // Продукты блюд из справочника на тех, кто на месте в день подачи.
  addServings(servings: Serving[], recipes: Map<string, Ingredient[]>) {
    for (const s of servings) {
      if (s.people <= 0) continue;
      for (const ing of recipes.get(nameKey(s.dish)) ?? []) this.add(ing.product, ing.quantity, [s.dish], s.people, ing.unit);
    }
  }

  list(): Need[] {
    return [...this.rows.values()].map((r) => ({ ...r, amount: r.amount === null ? null : Math.round(r.amount * 1000) / 1000 }));
  }
}

// Что уже есть в общем списке покупок: по названию (без учёта регистра) — сколько в каждой единице.
// Количество не указано или не число — продукт просто «есть».
type Existing = Map<string, Map<string, number>>;

export function existingPurchases(items: { name: string; data: string }[]): Existing {
  const result: Existing = new Map();
  for (const item of items) {
    const key = nameKey(item.name);
    if (!key) continue;
    const units = result.get(key) ?? new Map<string, number>();
    result.set(key, units);
    const data = parse(item.data);
    const unit = { kg: "кг", g: "г", pcs: "шт" }[String(data.unit)] ?? "";
    const parsed =
      typeof data.quantity === "number" ? (data.quantity > 0 ? normalize(data.quantity, unit) : null)
      : typeof data.quantity === "string" ? parseAmount(data.quantity)
      : null;
    if (parsed) units.set(parsed.unit, (units.get(parsed.unit) ?? 0) + parsed.amount);
  }
  return result;
}

// Убирает то, что уже есть: есть столько же или больше — продукта нет в предложении (он в
// `covered`); есть меньше в той же единице — предлагается разница; есть, но в другой единице
// или без количества — считается, что есть.
export function subtractExisting(needs: Need[], existing: Existing): { items: Need[]; covered: string[] } {
  const items: Need[] = [];
  const covered: string[] = [];
  for (const need of needs) {
    const have = existing.get(nameKey(need.product));
    if (!have) {
      items.push(need);
      continue;
    }
    const amount = need.amount !== null ? have.get(need.unit) : undefined;
    if (need.amount !== null && amount !== undefined && amount < need.amount - 1e-9) {
      items.push({ ...need, amount: Math.round((need.amount - amount) * 1000) / 1000, have: amount });
      continue;
    }
    if (!covered.some((c) => nameKey(c) === nameKey(need.product))) covered.push(need.product);
  }
  return { items, covered };
}

// Строка для окна: количество как в «Списке на один день» («1,5 кг»), в примечании — для каких
// блюд и сколько уже есть в списке.
export function suggestedItem(need: Need): SuggestedItem {
  const notes = [need.dishes.join(", ")];
  if (need.have) notes.push(`в списке уже ${formatDayAmount({ ...need, amount: need.have }, "ru")}`);
  return { name: need.product, quantity: formatDayAmount(need, "ru"), notes: notes.filter(Boolean).join(" · ") };
}
