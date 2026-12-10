// «Список покупок на один день» в «Еде и покупках»: продукты только для блюд меню в этот
// день. Продукты блюда берутся из справочника блюд (на одного человека) и умножаются на
// число людей, которые в этот день на месте (по разделу «Даты», `buildPresence`).
// Одинаковые продукты с одной единицей складываются. Без сервера и базы — общий для
// API и страницы.
import { buildMenu, MEALS, type FoodEvent } from "./food.ts";
import { formatNumber } from "./quantity.ts";

type Lang = "ru" | "en";

export interface Ingredient {
  product: string;
  quantity: string;
  unit: string;
}

export interface DayShoppingRow {
  product: string;
  amount: number | null; // null — количество не число («по вкусу»), тогда текст в `text`
  text: string;
  unit: string;
  dishes: string[];
}

export interface DayShopping {
  date: string;
  people: number;
  dishes: string[]; // блюда меню в этот день, по порядку приёмов пищи
  items: DayShoppingRow[];
  ai: string[]; // блюд нет в справочнике — продукты подобрал ИИ
  missing: string[]; // блюд нет в справочнике, и ИИ не помог
}

// Как `dishKey` в src/lib/dishes.ts (тот только для сервера).
export const nameKey = (name: string) => name.trim().toLowerCase();

// Блюда меню в выбранный день: завтрак, обед, ужин. Повтор блюда считается дважды.
export function dayDishes(event: FoodEvent, date: string): string[] {
  const day = buildMenu(event)
    .flatMap((w) => w.days)
    .find((d) => d.date === date);
  if (!day) return [];
  return MEALS.flatMap((meal) => (day.dishes[meal] ?? []).map((d) => d.name.trim())).filter(Boolean);
}

function amountOf(quantity: string): number | null {
  const value = Number(quantity.trim().replace(",", "."));
  return quantity.trim() && Number.isFinite(value) && value > 0 ? value : null;
}

export function sumIngredients(
  dishes: string[],
  recipes: Map<string, Ingredient[]>,
  people: number
): DayShoppingRow[] {
  const rows = new Map<string, DayShoppingRow>();
  if (people <= 0) return [];
  for (const dish of dishes) {
    for (const ing of recipes.get(nameKey(dish)) ?? []) {
      const product = ing.product.trim();
      if (!product) continue;
      const unit = ing.unit.trim();
      const amount = amountOf(ing.quantity);
      const text = amount === null ? ing.quantity.trim() : "";
      const key = `${nameKey(product)}|${amount === null ? `text:${nameKey(text)}` : unit}`;
      const row = rows.get(key);
      if (!row) {
        rows.set(key, { product, amount: amount === null ? null : amount * people, text, unit, dishes: [dish] });
        continue;
      }
      if (amount !== null && row.amount !== null) row.amount += amount * people;
      if (!row.dishes.includes(dish)) row.dishes.push(dish);
    }
  }
  for (const row of rows.values()) if (row.amount !== null) row.amount = Math.round(row.amount * 1000) / 1000;
  return [...rows.values()];
}

const BIG: Record<string, { unit: string; en: string; small: string }> = {
  г: { unit: "кг", en: "kg", small: "g" },
  мл: { unit: "л", en: "l", small: "ml" },
};
const EN: Record<string, string> = { шт: "pcs" };

// «1500 г» → «1,5 кг», «750 мл» → «750 мл», «4 шт». Нечисловое количество — как было.
export function formatDayAmount(row: DayShoppingRow, lang: Lang): string {
  if (row.amount === null) return row.text;
  const big = BIG[row.unit];
  if (big && row.amount >= 1000) return `${formatNumber(row.amount / 1000, lang)} ${lang === "en" ? big.en : big.unit}`;
  const unit = big ? (lang === "en" ? big.small : row.unit) : lang === "en" ? (EN[row.unit] ?? row.unit) : row.unit;
  return [formatNumber(row.amount, lang), unit].filter(Boolean).join(" ");
}
