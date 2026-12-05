// Количество в покупках и алкоголе: число и единица.
// Покупки: { quantity: 6, unit: "kg" | "g" | "pcs" } → «6 кг».
// Алкоголь: { quantity: 6, unit: "bottle", volumeL: 0.75 } → «6 бутылок по 0,75 л»,
// { quantity: 10, unit: "liter" } → «10 л».
// У старых позиций количество — текст («2 кг», «пара пачек»): показываем как есть.

type Lang = "ru" | "en";

export const PURCHASE_UNITS = ["kg", "g", "pcs"] as const;
export type PurchaseUnit = (typeof PURCHASE_UNITS)[number];
export const ALCOHOL_UNITS = ["bottle", "liter"] as const;
export type AlcoholUnit = (typeof ALCOHOL_UNITS)[number];

const UNIT_LABELS: Record<PurchaseUnit | "liter", Record<Lang, string>> = {
  kg: { ru: "кг", en: "kg" },
  g: { ru: "г", en: "g" },
  pcs: { ru: "шт", en: "pcs" },
  liter: { ru: "л", en: "l" },
};

export function unitLabel(unit: PurchaseUnit | "liter", lang: Lang): string {
  return UNIT_LABELS[unit][lang];
}

const positive = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;

// «0,75» по-русски, «0.75» по-английски.
export function formatNumber(value: number, lang: Lang): string {
  return new Intl.NumberFormat(lang === "ru" ? "ru-RU" : "en-GB", { maximumFractionDigits: 3, useGrouping: false }).format(
    value
  );
}

// «12,5» / «12.5» → 12.5. Пусто, ноль или мусор — undefined.
export function parseNumber(text: string): number | undefined {
  const value = Number(text.trim().replace(",", "."));
  return text.trim() && Number.isFinite(value) && value > 0 ? value : undefined;
}

export function pluralRu(n: number, forms: [string, string, string]): string {
  if (!Number.isInteger(n)) return forms[1];
  const tens = n % 100;
  const ones = n % 10;
  if (tens >= 11 && tens <= 14) return forms[2];
  if (ones === 1) return forms[0];
  if (ones >= 2 && ones <= 4) return forms[1];
  return forms[2];
}

const PURCHASE_UNIT_WORDS: [RegExp, PurchaseUnit][] = [
  [/^(кг|кило|килограмм|килограмма|килограммов|kg|kgs)$/, "kg"],
  [/^(г|гр|грамм|граммов|g|gr)$/, "g"],
  [/^(шт|штук|штуки|штука|pcs|pc|x)$/, "pcs"],
];

// Разбирает старое количество-текст: «2 кг», «500г», «3 шт.», «1,5». Не вышло — null.
export function parsePurchaseQuantity(text: string): { quantity: number; unit?: PurchaseUnit } | null {
  const match = text
    .trim()
    .toLowerCase()
    .match(/^(\d+(?:[.,]\d+)?)\s*([a-zа-яё]*)\.?$/);
  if (!match) return null;
  const quantity = parseNumber(match[1]);
  if (quantity === undefined) return null;
  if (!match[2]) return { quantity };
  const unit = PURCHASE_UNIT_WORDS.find(([re]) => re.test(match[2]))?.[1];
  return unit ? { quantity, unit } : null;
}

// Количество текстом (из ИИ-списка, импорта) → поля позиции: число и единица, если удалось
// разобрать, иначе текст как есть.
export function purchaseQuantityData(text: string | undefined): { quantity?: number | string; unit?: PurchaseUnit } {
  const value = (text ?? "").trim();
  if (!value) return {};
  const parsed = parsePurchaseQuantity(value);
  return parsed ? { quantity: parsed.quantity, ...(parsed.unit && { unit: parsed.unit }) } : { quantity: value };
}

export function formatPurchaseQuantity(data: Record<string, unknown>, lang: Lang): string {
  const { quantity, unit } = data;
  if (typeof quantity === "string") return quantity.trim();
  if (!positive(quantity)) return "";
  const n = formatNumber(quantity, lang);
  return PURCHASE_UNITS.includes(unit as PurchaseUnit) ? `${n} ${unitLabel(unit as PurchaseUnit, lang)}` : n;
}

export function formatAlcoholQuantity(data: Record<string, unknown>, lang: Lang): string {
  const { quantity, unit, volumeL } = data;
  if (typeof quantity === "string") return quantity.trim();
  if (!positive(quantity)) return "";
  const n = formatNumber(quantity, lang);
  if (unit === "liter") return `${n} ${unitLabel("liter", lang)}`;
  if (unit !== "bottle") return n;
  const bottles =
    lang === "ru" ? `${n} ${pluralRu(quantity, ["бутылка", "бутылки", "бутылок"])}` : `${n} ${quantity === 1 ? "bottle" : "bottles"}`;
  if (!positive(volumeL)) return bottles;
  const volume = `${formatNumber(volumeL, lang)} ${unitLabel("liter", lang)}`;
  return lang === "ru" ? `${bottles} по ${volume}` : `${bottles} × ${volume}`;
}
