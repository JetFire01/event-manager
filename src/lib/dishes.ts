// Справочник блюд: продукты на одного человека (`Dish.ingredients` — JSON-массив).
// Только для сервера.
import { prisma } from "@/lib/db";

export interface DishIngredient {
  product: string;
  quantity: string;
  unit: string;
}

export const DISH_NAME_MIN = 2;

// Названия сравниваются без учёта регистра и пробелов по краям: «Плов» и « плов » —
// одно блюдо. Так же сопоставляются позиции меню при расчёте списка покупок.
export function dishKey(name: string): string {
  return name.trim().toLowerCase();
}

function text(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

// null — пришёл не массив. Строки без названия продукта отбрасываются.
export function cleanIngredients(raw: unknown): DishIngredient[] | null {
  if (!Array.isArray(raw)) return null;
  return raw
    .filter((row): row is Record<string, unknown> => !!row && typeof row === "object")
    .map((row) => ({
      product: text(row.product),
      quantity: text(row.quantity),
      unit: text(row.unit),
    }))
    .filter((row) => row.product !== "");
}

export function parseIngredients(json: string): DishIngredient[] {
  try {
    return cleanIngredients(JSON.parse(json)) ?? [];
  } catch {
    return [];
  }
}

// Уникальность названия проверяется в коде: в SQLite lower() не знает кириллицу.
export async function findDuplicateDish(name: string, exceptId?: string) {
  const key = dishKey(name);
  const dishes = await prisma.dish.findMany({ select: { id: true, name: true } });
  return dishes.find((d) => d.id !== exceptId && dishKey(d.name) === key) ?? null;
}
