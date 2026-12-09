// Что происходит с тусовкой после окончания: на следующий день бот один раз напоминает
// должникам, через 30 дней тусовка уходит в архив (только чтение, переводы отмечать можно).
// Здесь только расчёты без базы — их проверяют тесты; запуск — src/lib/lifecycle-jobs.ts.
import { currencyOf, formatMoney } from "./currency.ts";
import { type PlanRow } from "./settlement.ts";

export const ARCHIVE_AFTER_DAYS = 30;
// Если сервер лежал, напоминание ещё уходит в течение недели; про старые тусовки
// (например, сразу после выкладки этой функции) бот не пишет.
export const REMINDER_WINDOW_DAYS = 7;

interface DatedEvent {
  startDate?: string | null;
  endDate?: string | null;
  blocks: { type: string; config: string }[];
}

const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : "");

function parse(json: string): Record<string, unknown> {
  try {
    const value = JSON.parse(json);
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

// Последний день тусовки (YYYY-MM-DD) из раздела «Даты»; "" — даты не указаны.
export function eventEnd(event: DatedEvent): string {
  const block = event.blocks.find((b) => b.type === "date_place");
  const config = block ? parse(block.config) : {};
  return (
    day(config.endDate) || day(config.startDate) || day(event.endDate) || day(event.startDate)
  );
}

// Первый день тусовки и место из раздела «Даты».
export function eventStart(event: DatedEvent): string {
  const block = event.blocks.find((b) => b.type === "date_place");
  const config = block ? parse(block.config) : {};
  return day(config.startDate) || day(event.startDate) || eventEnd(event);
}

export function eventPlace(event: DatedEvent): string {
  const block = event.blocks.find((b) => b.type === "date_place");
  const place = block ? parse(block.config).place : "";
  return typeof place === "string" ? place.trim() : "";
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Сегодняшняя дата по часам сервера.
export function localDay(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export const archiveDue = (end: string, today: string) => addDays(end, ARCHIVE_AFTER_DAYS) <= today;

export const reminderDue = (end: string, today: string) =>
  addDays(end, 1) <= today && today <= addDays(end, REMINDER_WINDOW_DAYS);

// Текст напоминания для одного должника; null — он никому не должен.
export function reminderText(
  debtorId: string,
  pending: PlanRow[],
  nickname: Map<string, string>,
  event: { id: string; title: string; currency?: string | null },
  appUrl?: string
): string | null {
  const rows = pending.filter((r) => r.fromUserId === debtorId && r.amount > 0);
  if (!rows.length) return null;
  const lines = rows.map((r) => `• ${nickname.get(r.toUserId) ?? "?"} — ${formatMoney(r.amount, currencyOf(event.currency))}`);
  const link = appUrl ? `\n${appUrl.replace(/\/$/, "")}/event/${event.id}/money` : "";
  return (
    `Тусовка «${event.title}» закончилась. Осталось перевести:\n${lines.join("\n")}\n\n` +
    `Когда переведёшь, нажми «Я перевёл» в разделе «Деньги».${link}`
  );
}

// ---------- Перед тусовкой ----------

// За сколько дней до начала напоминаем про опросник (и присылаем сводку в общий чат).
export const SURVEY_REMINDER_DAYS = 3;

// Сколько дней от today до date (обе — YYYY-MM-DD).
export function daysUntil(date: string, today: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

export const surveyReminderDue = (start: string, today: string) => {
  const left = daysUntil(start, today);
  return left >= 1 && left <= SURVEY_REMINDER_DAYS;
};

// Вещи — только накануне: если сервер в этот день лежал, напоминания не будет.
export const packReminderDue = (start: string, today: string) => daysUntil(start, today) === 1;

// Бот пишет людям только днём: REMINDER_HOURS="10-22" — с 10:00 до 22:00 по часам сервера.
export function withinHours(now: Date, spec?: string): boolean {
  const match = /^(\d{1,2})-(\d{1,2})$/.exec((spec ?? "").trim());
  const [from, to] = match ? [Number(match[1]), Number(match[2])] : [10, 22];
  const hour = now.getHours();
  return from <= hour && hour < to;
}

function days(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "день";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "дня";
  return "дней";
}

export function surveyReminderText(event: { id: string; title: string }, daysLeft: number, appUrl?: string): string {
  const when =
    daysLeft <= 1
      ? `Тусовка «${event.title}» уже завтра`
      : `До тусовки «${event.title}» осталось ${daysLeft} ${days(daysLeft)}`;
  const link = appUrl ? `\n${appUrl.replace(/\/$/, "")}/event/${event.id}/survey` : "";
  return `${when}, а опросник ещё не заполнен. Ответь на него — так все узнают, когда ты едешь и что берёшь.${link}`;
}
