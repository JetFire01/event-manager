// Единицы продуктов в справочнике блюд (на одного человека). Хранятся по-русски,
// в интерфейсе показываются на языке пользователя. Старые единицы, введённые раньше
// текстом («кг», «ст. л.»), остаются как были.
export const DISH_UNITS = ["г", "шт", "мл"] as const;

const EN: Record<string, string> = { г: "g", шт: "pcs", мл: "ml" };

export function dishUnitLabel(unit: string, lang: "ru" | "en"): string {
  return lang === "en" ? (EN[unit] ?? unit) : unit;
}
