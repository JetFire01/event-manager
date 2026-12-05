// Серые подписи строк в справочниках шаблонов (главная → «Шаблоны»):
// «машина · 5 мест», «6 мест · 40 за поездку», «инструктор, 3 часа · до 24 человек · 45 с человека».
// Валюты в приложении нет — цена просто число.
import { formatAmount } from "./overview.ts";
import { pluralRu } from "./quantity.ts";

type Lang = "ru" | "en";

export interface TransportTemplateData {
  id: string;
  kind: string;
  name: string;
  seats: number | null;
  notes: string | null;
}
export interface LodgingTemplateData {
  id: string;
  name: string;
  seats: number;
  price: number | null;
  notes: string | null;
}
export interface ActivityTemplateData {
  id: string;
  name: string;
  description: string | null;
  seats: number | null;
  price: number | null;
}

// «Инструктор, 3 часа» → «инструктор, 3 часа»; аббревиатуры («ГЭС») не трогаем.
export function lowerFirst(text: string): string {
  if (text.length > 1 && text[1] !== text[1].toLowerCase()) return text;
  return text.charAt(0).toLowerCase() + text.slice(1);
}

const join = (parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(" · ");
const note = (text: string | null) => (text ? lowerFirst(text) : null);

export function seatsText(n: number, lang: Lang): string {
  return lang === "ru" ? `${n} ${pluralRu(n, ["место", "места", "мест"])}` : `${n} ${n === 1 ? "seat" : "seats"}`;
}

export function transportSummary(t: TransportTemplateData, lang: Lang): string {
  const car = t.kind === "car";
  return join([
    car ? (lang === "ru" ? "машина" : "car") : lang === "ru" ? "другое" : "other",
    car && t.seats ? seatsText(t.seats, lang) : lang === "ru" ? "без мест" : "no seats",
    note(t.notes),
  ]);
}

export function lodgingSummary(t: LodgingTemplateData, lang: Lang): string {
  return join([
    seatsText(t.seats, lang),
    t.price ? `${formatAmount(t.price)} ${lang === "ru" ? "за поездку" : "per trip"}` : null,
    note(t.notes),
  ]);
}

export function activitySummary(t: ActivityTemplateData, lang: Lang): string {
  const people =
    !!t.seats &&
    (lang === "ru"
      ? `до ${t.seats} ${pluralRu(t.seats, ["человека", "человек", "человек"])}`
      : `up to ${t.seats} ${t.seats === 1 ? "person" : "people"}`);
  const cost = t.price
    ? `${formatAmount(t.price)} ${lang === "ru" ? "с человека" : "per person"}`
    : lang === "ru"
      ? "бесплатно"
      : "free";
  return join([note(t.description), people, cost]);
}
