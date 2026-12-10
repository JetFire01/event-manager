type SeatData = { transportType?: unknown; totalSeats?: unknown };

const count = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : 0);

// Сколько человек помещается в машину. Водителя автоматически не сажаем: кто
// зарегистрировал машину или платит за неё, записывается сам, как все.
export function carSeats(data: SeatData): number {
  return count(data.totalSeats) || 4;
}

// Мест в транспорте: у машины — всегда (по умолчанию 4), у автобуса, поезда, самолёта —
// если указали; 0 — без ограничения.
export function transportSeats(data: SeatData): number {
  return data.transportType === "car" ? carSeats(data) : count(data.totalSeats);
}

export function tentSpots(data: SeatData): number {
  return count(data.totalSeats) || 2;
}

// Предел заявок такого типа на позицию; null — без ограничения.
export function claimLimit(blockType: string, claimType: string, data: SeatData): number | null {
  if (blockType === "transport" && claimType === "book_seat") return transportSeats(data) || null;
  if (blockType === "tent" && claimType === "book_spot") return tentSpots(data);
  return null;
}

// Переезд: каждый транспорт — один отрезок пути со своими выездом и прибытием.
export interface Leg {
  date: string; // день выезда YYYY-MM-DD или ""
  time: string; // HH:MM или ""
  arrivalDate: string;
  arrivalTime: string;
}

const text = (v: unknown) => (typeof v === "string" ? v : "");
const day = (v: unknown) => (/^\d{4}-\d{2}-\d{2}/.test(text(v)) ? text(v).slice(0, 10) : "");
const hm = (v: unknown) => (/^\d{2}:\d{2}/.test(text(v)) ? text(v).slice(0, 5) : "");

export function legOf(data: Record<string, unknown>): Leg {
  return {
    date: day(data.departureDate),
    time: hm(data.startTime),
    arrivalDate: day(data.arrivalDate),
    arrivalTime: hm(data.arrivalTime),
  };
}

// Когда человек занят этим переездом: [начало, конец] строками «YYYY-MM-DDTHH:MM».
// Нет времени выезда — с начала дня; есть прибытие — до него (нет времени прибытия —
// до конца дня прибытия); прибытия нет, а время выезда есть — только момент выезда;
// ни того ни другого — весь день выезда. Без дня выезда — null.
function span(leg: Leg): { from: string; to: string } | null {
  if (!leg.date) return null;
  const from = `${leg.date}T${leg.time || "00:00"}`;
  if (leg.arrivalDate || leg.arrivalTime) {
    const to = `${leg.arrivalDate || leg.date}T${leg.arrivalTime || "24:00"}`;
    return { from, to: to < from ? from : to };
  }
  return { from, to: leg.time ? from : `${leg.date}T24:00` };
}

// Нельзя ехать двумя транспортами одновременно. Переезд без дня выезда пересекается
// со всеми. Приехал в 12:00 — в 12:00 уже можно уехать дальше.
export function legsOverlap(a: Leg, b: Leg): boolean {
  const x = span(a);
  const y = span(b);
  if (!x || !y) return true;
  return x.from === y.from || (x.from < y.to && y.from < x.to);
}

// Хронологический порядок переездов; без дня выезда — в конце.
export function legOrder(a: Leg, b: Leg): number {
  if (!a.date || !b.date) return a.date ? -1 : b.date ? 1 : 0;
  return `${a.date}T${a.time || "00:00"}`.localeCompare(`${b.date}T${b.time || "00:00"}`);
}
