// Раздел «Транспорт»: переезды по порядку и кто остался без места. Только чтение.
// Каждая позиция — один переезд (машина, автобус, поезд, самолёт…) со своими выездом,
// прибытием, местами и ценой. Обратная дорога — отдельный переезд.
import { legOf, legOrder, transportSeats, type Leg } from "./seats.ts";
import { eventDates, type PresenceEvent } from "./presence.ts";

interface Claim {
  id: string;
  claimType: string;
  user: { id: string; nickname: string };
}
interface Item {
  id: string;
  name: string;
  data: string;
  claims: Claim[];
}
export interface TransportEvent extends PresenceEvent {
  blocks: (PresenceEvent["blocks"][number] & { items: Item[] })[];
}

export const TRANSPORT_TYPES = ["car", "bus", "train", "plane", "other"] as const;
export type TransportType = (typeof TRANSPORT_TYPES)[number];

export function transportType(data: Record<string, unknown>): TransportType {
  return (TRANSPORT_TYPES as readonly unknown[]).includes(data.transportType)
    ? (data.transportType as TransportType)
    : "other";
}

export interface Vehicle extends Leg {
  id: string;
  name: string;
  type: TransportType;
  from: string;
  to: string;
  notes: string;
  cost: number;
  payerId: string;
  payerName: string;
  passengers: { id: string; nickname: string; claimId: string }[];
  seats: number; // всего мест; 0 — без ограничения
  taken: number; // сколько записалось
  data: Record<string, unknown>;
}

export interface TransportView {
  days: { date: string; legs: Vehicle[] }[]; // по дням выезда; "" — без даты, в конце
  dates: string[]; // дни выезда для фильтра
  withoutSeat: { date: string; names: string[] }[];
  ownWay: string[]; // в опроснике «своим ходом», но ни в каком транспорте
}

function parse(json: string): Record<string, unknown> {
  try {
    const value = JSON.parse(json);
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}
const str = (v: unknown) => (typeof v === "string" ? v : "");
const day = (v: unknown) => (/^\d{4}-\d{2}-\d{2}/.test(str(v)) ? str(v).slice(0, 10) : "");
const money = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

// Все переезды по порядку: по дню и времени выезда, без даты — в конце.
export function vehicles(event: TransportEvent): Vehicle[] {
  const names = new Map(event.participants.map((p) => [p.user.id, p.user.nickname]));
  return event.blocks
    .filter((b) => b.type === "transport")
    .flatMap((b) => b.items)
    .map((item) => {
      const data = parse(item.data);
      const payerId = str(data.buyerUserId);
      const passengers = item.claims
        .filter((c) => c.claimType === "book_seat")
        .map((c) => ({ ...c.user, claimId: c.id }));
      return {
        ...legOf(data),
        id: item.id,
        name: item.name,
        type: transportType(data),
        from: str(data.startPlace),
        to: str(data.toPlace),
        notes: str(data.notes),
        cost: money(data.cost),
        payerId,
        payerName: names.get(payerId) || str(data.buyerName),
        passengers,
        seats: transportSeats(data),
        taken: passengers.length,
        data,
      };
    })
    .sort(legOrder);
}

export function buildTransport(event: TransportEvent, date: string): TransportView {
  const all = vehicles(event);
  const dates = [...new Set(all.map((v) => v.date).filter(Boolean))];
  const shown = date ? all.filter((v) => v.date === date) : all;
  const days: TransportView["days"] = [];
  for (const v of shown) {
    const last = days[days.length - 1];
    if (last && last.date === v.date) last.legs.push(v);
    else days.push({ date: v.date, legs: [v] });
  }

  const range = eventDates(event);
  const datePlace = event.blocks.find((b) => b.type === "date_place");
  const transportBlock = event.blocks.find((b) => b.type === "transport");
  const answer = (p: TransportEvent["participants"][number], blockId?: string) => {
    const r = blockId ? p.surveyResponses.find((s) => s.blockId === blockId) : undefined;
    return r ? parse(r.response) : {};
  };

  // Без места — кому не на чем приехать и уехать: из дней, когда есть переезды и человек на месте
  // (по «Датам» и своим датам), берём первый и последний; если в этот день он не едет ни одним
  // транспортом, который в пути, — он без места. Переездов нет — без места все, кто не записан.
  const groups = new Map<string, string[]>();
  const ownWay: string[] = [];
  for (const p of event.participants) {
    if (p.attending !== "yes") continue;
    const mine = all.filter((v) => v.passengers.some((u) => u.id === p.user.id));
    if (answer(p, transportBlock?.id).mode === "self") {
      if (!mine.length) ownWay.push(p.user.nickname);
      continue;
    }
    // В пути в этот день: от дня выезда до дня прибытия; переезд без даты — в любой день.
    const moving = (d: string) => mine.some((v) => !v.date || (v.date <= d && d <= (v.arrivalDate || v.date)));
    const own = answer(p, datePlace?.id);
    let from = range ? day(own.startDate) || range.start : "";
    let to = range ? day(own.endDate) || range.end : "";
    if (range) {
      if (from < range.start) from = range.start;
      if (to > range.end) to = range.end;
      if (to < from) to = from;
    }
    const present = (d: string) => !range || (from <= d && d <= to);
    const legDays = dates.filter(present).sort();
    const check = new Set(legDays.length ? [legDays[0], legDays[legDays.length - 1]] : []);
    if (!check.size && !mine.length) check.add("");
    for (const d of check) {
      if (date && d !== date) continue;
      if (d ? moving(d) : mine.length) continue;
      groups.set(d, [...(groups.get(d) ?? []), p.user.nickname]);
    }
  }

  return {
    days,
    dates,
    withoutSeat: [...groups]
      .sort(([a], [b]) => (!a || !b ? (a ? -1 : 1) : a.localeCompare(b)))
      .map(([d, names]) => ({ date: d, names })),
    ownWay,
  };
}

