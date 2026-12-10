import { formatAmount } from "./overview.ts";

// Валюта тусовки — только обозначение у сумм, курсов и пересчёта нет.
export const CURRENCIES = ["BYN", "USD", "EUR", "CHF"] as const;
export type Currency = (typeof CURRENCIES)[number];
export const DEFAULT_CURRENCY: Currency = "BYN";

export function isCurrency(value: unknown): value is Currency {
  return typeof value === "string" && (CURRENCIES as readonly string[]).includes(value);
}

// Незнакомое значение (старая запись, ошибка) — валюта по умолчанию.
export function currencyOf(value: unknown): Currency {
  return isCurrency(value) ? value : DEFAULT_CURRENCY;
}

// «28.18 BYN», «−10 USD». Пробел неразрывный: код не уезжает на другую строку.
export function formatMoney(value: number, currency: Currency): string {
  return `${formatAmount(value)} ${currency}`;
}
