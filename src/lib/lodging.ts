// Раздел «Ночлег»: палатки, отели, апартаменты; хватает ли мест по ночам, кто без места. Только чтение.
import { tentSpots } from "./seats.ts";
import { buildPresence, type PresenceEvent } from "./presence.ts";

interface Item {
  id: string;
  name: string;
  data: string;
  claims: { id: string; claimType: string; user: { id: string; nickname: string } }[];
}
export interface LodgingEvent extends PresenceEvent {
  blocks: (PresenceEvent["blocks"][number] & { items: Item[] })[];
}

// Тип ночлега: `kind` в данных позиции. Старые позиции без него — палатки.
export const LODGING_KINDS = ["tent", "hotel", "apartment"] as const;
export type LodgingKind = (typeof LODGING_KINDS)[number];
export const lodgingKind = (data: Record<string, unknown>): LodgingKind =>
  data.kind === "hotel" || data.kind === "apartment" ? data.kind : "tent";

export interface Tent {
  id: string;
  name: string;
  kind: LodgingKind;
  spots: number;
  notes: string;
  cost: number; // 0 — цены нет
  checkInDate: string;
  checkInTime: string;
  checkOutDate: string;
  checkOutTime: string;
  period: string; // ключ для фильтра «Даты»: «заселение~выселение», "" — дат нет
  people: { id: string; nickname: string; claimId: string }[];
  data: Record<string, unknown>;
}

export interface Night {
  date: string; // ночь с date на следующий день
  people: number;
  spots: number; // мест в эту ночь: ночлеги без дат — всегда, с датами — с заселения до выселения
}

export interface Lodging {
  tents: Tent[];
  spots: number;
  nights: Night[];
  short: Night[]; // ночи, когда людей больше, чем мест
  withoutSpot: string[]; // едут, но ни в одном ночлеге
  periods: string[]; // периоды проживания для фильтра «Даты», по дате заселения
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

export function tents(event: LodgingEvent): Tent[] {
  return event.blocks
    .filter((b) => b.type === "tent")
    .flatMap((b) => b.items)
    .map((item) => {
      const data = parse(item.data);
      const checkInDate = str(data.checkInDate);
      const checkOutDate = str(data.checkOutDate);
      return {
        id: item.id,
        name: item.name,
        kind: lodgingKind(data),
        spots: tentSpots(data),
        notes: str(data.notes),
        cost: typeof data.cost === "number" && Number.isFinite(data.cost) && data.cost > 0 ? data.cost : 0,
        checkInDate,
        checkInTime: str(data.checkInTime),
        checkOutDate,
        checkOutTime: str(data.checkOutTime),
        period: checkInDate || checkOutDate ? `${checkInDate}~${checkOutDate}` : "",
        people: item.claims.filter((c) => c.claimType === "book_spot").map((c) => ({ ...c.user, claimId: c.id })),
        data,
      };
    });
}

// Даты проживания из данных позиции.
export interface Stay {
  checkInDate: string;
  checkOutDate: string;
}
export const stayOf = (data: Record<string, unknown>): Stay => ({
  checkInDate: str(data.checkInDate),
  checkOutDate: str(data.checkOutDate),
});

// Жить можно только в одном ночлеге за ночь: ночи [заселение, выселение) двух ночлегов
// пересекаются. Нет даты заселения или выселения — с этой стороны без границы, поэтому
// ночлег без дат пересекается с любым.
export const staysOverlap = (a: Stay, b: Stay) =>
  (!a.checkInDate || !b.checkOutDate || a.checkInDate < b.checkOutDate) &&
  (!b.checkInDate || !a.checkOutDate || b.checkInDate < a.checkOutDate);

// Ночлег занят в ночь с date на следующий день: от заселения (включительно) до выселения.
export const coversNight = (tent: Tent, date: string) =>
  (!tent.checkInDate || date >= tent.checkInDate) && (!tent.checkOutDate || date < tent.checkOutDate);

export function buildLodging(event: LodgingEvent): Lodging {
  const list = tents(event);
  const spots = list.reduce((s, t) => s + t.spots, 0);
  const presence = buildPresence(event);
  const nights = presence
    ? presence.days.slice(0, -1).map((d) => ({
        date: d.date,
        people: d.staying,
        spots: list.filter((t) => coversNight(t, d.date)).reduce((s, t) => s + t.spots, 0),
      }))
    : [];
  const booked = new Set(list.flatMap((t) => t.people.map((p) => p.id)));
  return {
    tents: list,
    spots,
    nights,
    short: nights.filter((n) => n.people > n.spots),
    withoutSpot: event.participants
      .filter((p) => p.attending === "yes" && !booked.has(p.user.id))
      .map((p) => p.user.nickname),
    periods: [...new Set(list.map((t) => t.period).filter(Boolean))].sort(),
  };
}
