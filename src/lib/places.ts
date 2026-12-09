// Раздел «Даты»: места поездки по дням (например, тур по нескольким городам).
// Конфиг блока date_place: `places` — все места по порядку, у каждого могут быть свои даты
// и время; `place` — название первого места (его читают погода, сводка в чате и старые тусовки).
// Нет `places` — одно место из `place` на все дни.

export interface TripPlace {
  place: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
}

export interface PlaceOnDay {
  place: string;
  from: string; // время приезда, если место начинается в этот день
  until: string; // время отъезда, если место заканчивается в этот день
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : "");
const time = (v: unknown) => (typeof v === "string" && /^\d{2}:\d{2}/.test(v) ? v.slice(0, 5) : "");

export const emptyPlace = (): TripPlace => ({ place: "", startDate: "", startTime: "", endDate: "", endTime: "" });

export const hasDates = (p: TripPlace) => Boolean(p.startDate || p.endDate);

export function tripPlaces(config: Record<string, unknown>): TripPlace[] {
  if (Array.isArray(config.places)) {
    return config.places
      .filter((p): p is Record<string, unknown> => !!p && typeof p === "object")
      .map((p) => ({
        place: text(p.place),
        startDate: day(p.startDate),
        startTime: time(p.startTime),
        endDate: day(p.endDate),
        endTime: time(p.endTime),
      }))
      .filter((p) => p.place);
  }
  const place = text(config.place);
  return place ? [{ ...emptyPlace(), place }] : [];
}

// Что записать в конфиг: пустые места убираются, время без даты не хранится. Одно место без
// дат — как раньше, только `place`.
export function placesConfig(list: TripPlace[]): { place: string; places?: TripPlace[] } {
  const places = list
    .map((p) => ({
      place: p.place.trim(),
      startDate: day(p.startDate),
      startTime: day(p.startDate) ? time(p.startTime) : "",
      endDate: day(p.endDate),
      endTime: day(p.endDate) ? time(p.endTime) : "",
    }))
    .filter((p) => p.place);
  const place = places[0]?.place ?? "";
  if (places.length <= 1 && !places.some(hasDates)) return { place };
  return { place, places };
}

// Где мы в этот день. Место со своими датами — с начала по конец (без начала — с первого дня
// поездки, без конца — до последнего). Место без дат — на все дни, где не указано другое.
// В день переезда — несколько мест по порядку.
export function placesOn(places: TripPlace[], date: string, trip: { start: string; end: string }): PlaceOnDay[] {
  const dated = places
    .filter(hasDates)
    .filter((p) => (p.startDate || trip.start) <= date && date <= (p.endDate || trip.end))
    .sort((a, b) => (a.startDate || trip.start).localeCompare(b.startDate || trip.start));
  const list = dated.length ? dated : places.filter((p) => !hasDates(p));
  return list.map((p) => ({
    place: p.place,
    from: p.startDate === date ? p.startTime : "",
    until: p.endDate === date ? p.endTime : "",
  }));
}

// Подряд идущие даты — в отрезки: ["01","02","05"] → [["01","02"],["05","05"]].
export function dateRuns(dates: string[], next: (date: string) => string): [string, string][] {
  const runs: [string, string][] = [];
  for (const date of [...dates].sort()) {
    const last = runs[runs.length - 1];
    if (last && next(last[1]) === date) last[1] = date;
    else runs.push([date, date]);
  }
  return runs;
}
