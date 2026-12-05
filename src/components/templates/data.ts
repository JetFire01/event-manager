// Данные вкладки «Шаблоны» на главной: что приходит из /api/event-templates, /api/dishes
// и справочников транспорта, ночлега и активностей.
import { t, serverError, type Lang } from "@/lib/i18n";

export type {
  TransportTemplateData,
  LodgingTemplateData,
  ActivityTemplateData,
} from "@/lib/template-summary";

export interface TemplateData {
  id: string;
  name: string;
  place: string | null;
  equipmentItems: string;
  createdBy: string;
}

// Продукт блюда на одного человека (как в src/lib/dishes.ts).
export interface FoodNormProduct {
  product: string;
  quantity: string;
  unit: string;
}

export interface DishData {
  id: string;
  name: string;
  ingredients: string;
}

export interface EquipmentItemTemplate {
  name: string;
  quantity: string;
  itemMode: "bring" | "buy";
}

// null — сервер ответил ошибкой: показанный список не меняем.
export async function loadList<T>(url: string): Promise<T[] | null> {
  const res = await fetch(url).catch(() => null);
  return res?.ok ? res.json() : null;
}

export function parseList<T>(json: string | undefined): T[] {
  try {
    return json ? JSON.parse(json) : [];
  } catch {
    return [];
  }
}

// Сохранение из окна: null — получилось, иначе текст ошибки для окна.
export async function saveTo(
  url: string,
  method: "POST" | "PATCH",
  payload: unknown,
  lang: Lang
): Promise<string | null> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => null);
  if (res?.ok) return null;
  const data = await res?.json().catch(() => ({}));
  return serverError(data?.error ?? "", lang) || t("templates.saveError", lang);
}

// Поле-число из окна: пусто → null, иначе число (запятая тоже годится).
export function numberOrNull(text: string): number | null {
  const value = text.trim().replace(",", ".");
  if (!value) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : NaN;
}
