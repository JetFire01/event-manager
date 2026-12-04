// Раздел «Ночлег»: палатки, хватает ли мест по ночам, кто без места. Только чтение.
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

export interface Tent {
  id: string;
  name: string;
  spots: number;
  notes: string;
  people: { id: string; nickname: string }[];
  data: Record<string, unknown>;
}

export interface Night {
  date: string; // ночь с date на следующий день
  people: number;
}

export interface Lodging {
  tents: Tent[];
  spots: number;
  nights: Night[];
  short: Night[]; // ночи, когда людей больше, чем мест
  withoutSpot: string[]; // едут, но ни в одной палатке
}

function parse(json: string): Record<string, unknown> {
  try {
    const value = JSON.parse(json);
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

export function tents(event: LodgingEvent): Tent[] {
  return event.blocks
    .filter((b) => b.type === "tent")
    .flatMap((b) => b.items)
    .map((item) => {
      const data = parse(item.data);
      return {
        id: item.id,
        name: item.name,
        spots: tentSpots(data),
        notes: typeof data.notes === "string" ? data.notes : "",
        people: item.claims.filter((c) => c.claimType === "book_spot").map((c) => c.user),
        data,
      };
    });
}

export function buildLodging(event: LodgingEvent): Lodging {
  const list = tents(event);
  const spots = list.reduce((s, t) => s + t.spots, 0);
  const presence = buildPresence(event);
  const nights = presence ? presence.days.slice(0, -1).map((d) => ({ date: d.date, people: d.staying })) : [];
  const booked = new Set(list.flatMap((t) => t.people.map((p) => p.id)));
  return {
    tents: list,
    spots,
    nights,
    short: nights.filter((n) => n.people > spots),
    withoutSpot: event.participants
      .filter((p) => p.attending === "yes" && !booked.has(p.user.id))
      .map((p) => p.user.nickname),
  };
}
