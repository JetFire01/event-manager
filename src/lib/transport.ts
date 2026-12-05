// Раздел «Транспорт»: машины и другой транспорт по направлению «Туда / Обратно»,
// кто остался без места. Только чтение. Транспорт «туда и обратно» — одна позиция,
// но в списке он виден в обе стороны, у каждой свои пассажиры (seatLegs).
import { passengerSeats, seatLegs, type Direction } from "./seats.ts";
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

export type { Direction };

export interface Vehicle {
  id: string;
  name: string;
  isCar: boolean;
  roundTrip: boolean;
  direction: Direction; // сторона; у «туда и обратно» — две записи с одним id
  date: string; // день выезда YYYY-MM-DD или ""
  time: string;
  place: string;
  notes: string;
  driverId: string;
  driverName: string;
  claimType: string; // какой заявкой записываются на эту сторону
  passengers: { id: string; nickname: string; claimId: string }[];
  seats: number; // всего мест вместе с водителем (только машины)
  taken: number; // занято вместе с водителем
  data: Record<string, unknown>;
}

export interface TransportView {
  cars: Vehicle[];
  others: Vehicle[];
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

// Все стороны всего транспорта: у «туда и обратно» — две записи.
export function vehicles(event: TransportEvent): Vehicle[] {
  const names = new Map(event.participants.map((p) => [p.user.id, p.user.nickname]));
  return event.blocks
    .filter((b) => b.type === "transport")
    .flatMap((b) => b.items)
    .flatMap((item) => {
      const data = parse(item.data);
      const isCar = data.transportType === "car";
      const driverId = isCar ? str(data.fuelBuyerUserId) : "";
      const driverName = isCar ? names.get(driverId) || str(data.fuelBuyerName) : "";
      const seats = isCar ? passengerSeats(data) + 1 : 0;
      const legs = seatLegs(data);
      return legs.map((leg) => {
        const passengers = item.claims
          .filter((c) => c.claimType === leg.claimType)
          .map((c) => ({ ...c.user, claimId: c.id }));
        return {
          id: item.id,
          name: item.name,
          isCar,
          roundTrip: legs.length > 1,
          direction: leg.direction,
          date: day(leg.date),
          time: leg.time,
          place: leg.place,
          notes: str(data.notes),
          driverId,
          driverName,
          claimType: leg.claimType,
          passengers,
          seats,
          taken: isCar ? passengers.length + 1 : passengers.length,
          data,
        };
      });
    });
}

// Транспорт по одной записи на позицию (для правки): у «туда и обратно» — сторона «туда».
export function transportItems(event: TransportEvent): Vehicle[] {
  return vehicles(event).filter((v) => !(v.roundTrip && v.direction === "back"));
}

export function buildTransport(event: TransportEvent, direction: Direction, date: string): TransportView {
  const all = vehicles(event).filter((v) => v.direction === direction);
  const dates = [...new Set(all.map((v) => v.date).filter(Boolean))].sort();
  const shown = date ? all.filter((v) => v.date === date) : all;

  const range = eventDates(event);
  const datePlace = event.blocks.find((b) => b.type === "date_place");
  const transportBlock = event.blocks.find((b) => b.type === "transport");
  const answer = (p: TransportEvent["participants"][number], blockId?: string) => {
    const r = blockId ? p.surveyResponses.find((s) => s.blockId === blockId) : undefined;
    return r ? parse(r.response) : {};
  };

  const seated = new Set<string>();
  for (const v of all) {
    for (const p of v.passengers) seated.add(p.id);
    if (v.driverId) seated.add(v.driverId);
    // У старых машин водитель записан только ником.
    if (!v.driverId && v.driverName) {
      const p = event.participants.find((x) => x.user.nickname === v.driverName);
      if (p) seated.add(p.user.id);
    }
  }

  const groups = new Map<string, string[]>();
  const ownWay: string[] = [];
  for (const p of event.participants) {
    if (p.attending !== "yes" || seated.has(p.user.id)) continue;
    if (answer(p, transportBlock?.id).mode === "self") {
      ownWay.push(p.user.nickname);
      continue;
    }
    const dates = answer(p, datePlace?.id);
    const when =
      direction === "there" ? day(dates.startDate) || range?.start || "" : day(dates.endDate) || range?.end || "";
    if (date && when !== date) continue;
    groups.set(when, [...(groups.get(when) ?? []), p.user.nickname]);
  }

  return {
    cars: shown.filter((v) => v.isCar),
    others: shown.filter((v) => !v.isCar),
    dates,
    withoutSeat: [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([d, names]) => ({ date: d, names })),
    ownWay,
  };
}
