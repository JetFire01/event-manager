// Тексты для общего чата компании в Telegram: сводка по тусовке (/summary и за 3 дня
// до начала) и «кто кому переводит» на следующий день после окончания.
// Только расчёты и текст, без базы; рассылка — src/lib/bot-chat.ts.
import { gearList } from "./gear.ts";
import { purchases } from "./food.ts";
import { eventEnd, eventPlace, eventStart } from "./lifecycle.ts";
import { formatDateRange } from "./overview.ts";
import { currencyOf, formatMoney } from "./currency.ts";
import { type PlanRow } from "./settlement.ts";

interface Claim {
  id: string;
  claimType: string;
  data: string;
  user: { id: string; nickname: string };
}
export interface SummaryEvent {
  id: string;
  title: string;
  currency?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  blocks: {
    id: string;
    type: string;
    config: string;
    items: { id: string; name: string; data: string; claims: Claim[] }[];
  }[];
  participants: {
    attending: string;
    user: { id: string; nickname: string };
    surveyResponses: { blockId: string; response: string }[];
  }[];
}

const MAX_LINES = 15;

function capped(lines: string[]): string[] {
  return lines.length > MAX_LINES
    ? [...lines.slice(0, MAX_LINES), `… и ещё ${lines.length - MAX_LINES}`]
    : lines;
}

function link(appUrl: string | undefined, path: string): string[] {
  return appUrl ? [`${appUrl.replace(/\/$/, "")}${path}`] : [];
}

function debtLines(event: SummaryEvent, pending: PlanRow[]): string[] {
  const name = new Map(event.participants.map((p) => [p.user.id, p.user.nickname]));
  return capped(
    pending
      .filter((r) => r.amount > 0)
      .map((r) => `• ${name.get(r.fromUserId) ?? "?"} → ${name.get(r.toUserId) ?? "?"}: ${formatMoney(r.amount, currencyOf(event.currency))}`)
  );
}

// Кто едет, чего не хватает (вещи и покупки, за которые никто не взялся), кто кому переводит.
export function chatSummaryText(event: SummaryEvent, pending: PlanRow[], appUrl?: string): string {
  const start = eventStart(event);
  const dates = start ? formatDateRange(start, eventEnd(event), "ru") : "";
  const lines = [[`📋 «${event.title}»`, dates, eventPlace(event)].filter(Boolean).join(" · "), ""];

  const names = (status: "yes" | "no" | "unknown") =>
    event.participants
      .filter((p) => (p.attending === "yes" || p.attending === "no" ? p.attending : "unknown") === status)
      .map((p) => p.user.nickname);
  const going = names("yes");
  const unknown = names("unknown");
  const notGoing = names("no");
  lines.push(`Едут (${going.length}): ${going.join(", ") || "пока никто"}`);
  if (unknown.length) lines.push(`Ещё не ответили (${unknown.length}): ${unknown.join(", ")}`);
  if (notGoing.length) lines.push(`Не едут: ${notGoing.join(", ")}`);

  const gear = gearList(event);
  const missing = gear
    // Вещь «купить», за которую кто-то взялся, разобрана, даже если ещё не куплена.
    .filter((g) => !g.forEveryone && g.have < g.needed && !(g.buy && g.buyer))
    .map((g) => {
      const state = g.have > 0 ? `${g.have} из ${g.needed}` : g.buy ? "никто не покупает" : "никто не берёт";
      return `• ${g.name} — ${state}`;
    });
  const food = purchases(event);
  const untaken = food
    .filter((p) => !p.buyer && !p.bought)
    .map((p) => `• ${p.name}${p.quantity.trim() ? ` — ${p.quantity.trim()}` : ""}`);
  if (missing.length) lines.push("", "Не хватает вещей:", ...capped(missing));
  if (untaken.length) lines.push("", "Никто не взялся купить:", ...capped(untaken));
  if (!missing.length && !untaken.length && (gear.length || food.length)) {
    lines.push("", "Все вещи и покупки разобраны 👍");
  }

  const debts = debtLines(event, pending);
  if (debts.length) lines.push("", "Кто кому переводит:", ...debts);

  lines.push("", ...link(appUrl, `/event/${event.id}`));
  return lines.join("\n").trim();
}

// На следующий день после окончания; null — никто никому не должен.
export function chatDebtsText(event: SummaryEvent, pending: PlanRow[], appUrl?: string): string | null {
  const debts = debtLines(event, pending);
  if (!debts.length) return null;
  return [
    `Тусовка «${event.title}» закончилась. Кто кому переводит:`,
    ...debts,
    "",
    "Когда переведёте, нажмите «Я перевёл» в разделе «Деньги».",
    ...link(appUrl, `/event/${event.id}/money`),
  ].join("\n");
}
