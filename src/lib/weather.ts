// Прогноз погоды на дни тусовки (раздел «Даты»). Источник — Open-Meteo: бесплатно и без
// ключа. Прогноз есть только на 16 дней вперёд, поэтому раньше показываем подсказку.
// Запросы идут с сервера (на Pi), ответы кешируются в памяти.
// OPEN_METEO_BASE — подмена адреса для тестов (поддельный Open-Meteo), как GEMINI_API_BASE.

export const FORECAST_DAYS = 16;

export interface WeatherDay {
  date: string; // YYYY-MM-DD
  code: number; // код погоды WMO
  max: number | null;
  min: number | null;
  precipitation: number | null; // вероятность осадков, %
}

export type Weather =
  | { status: "no_place" | "no_dates" | "past" | "too_far" }
  | { status: "not_found"; query: string }
  | { status: "ok"; place: string; days: WeatherDay[]; partial: boolean };

// Значок и текст (ключ i18n) по коду погоды WMO.
export function weatherKind(code: number): { icon: string; key: string } {
  if (code === 0) return { icon: "☀️", key: "weather.clear" };
  if (code === 1) return { icon: "🌤️", key: "weather.mostlyClear" };
  if (code === 2) return { icon: "⛅", key: "weather.partlyCloudy" };
  if (code === 3) return { icon: "☁️", key: "weather.overcast" };
  if (code === 45 || code === 48) return { icon: "🌫️", key: "weather.fog" };
  if (code >= 51 && code <= 57) return { icon: "🌦️", key: "weather.drizzle" };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { icon: "🌧️", key: "weather.rain" };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { icon: "🌨️", key: "weather.snow" };
  if (code >= 95) return { icon: "⛈️", key: "weather.thunder" };
  return { icon: "🌡️", key: "weather.unknown" };
}

// «+21°», «−3°», «0°».
export function formatTemp(t: number | null): string {
  if (t === null) return "—";
  const n = Math.round(t);
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)}°`;
}

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// Есть ли смысл спрашивать прогноз. today — сегодняшний день (YYYY-MM-DD).
// День запаса с обеих сторон: у места тусовки может быть другой часовой пояс.
export function forecastWindow(start: string, end: string, today: string): "past" | "too_far" | "ok" {
  if (end < addDays(today, -1)) return "past";
  if (start > addDays(today, FORECAST_DAYS)) return "too_far";
  return "ok";
}

// Дни тусовки из ответа Open-Meteo (daily: time, weather_code, …).
export function pickDays(daily: Record<string, unknown> | undefined, start: string, end: string): WeatherDay[] {
  const list = (key: string) => (Array.isArray(daily?.[key]) ? (daily[key] as unknown[]) : []);
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const codes = list("weather_code");
  const max = list("temperature_2m_max");
  const min = list("temperature_2m_min");
  const rain = list("precipitation_probability_max");
  return list("time")
    .map((date, i) => ({
      date: String(date),
      code: num(codes[i]) ?? -1,
      max: num(max[i]),
      min: num(min[i]),
      precipitation: num(rain[i]),
    }))
    .filter((d) => d.date >= start && d.date <= end);
}

const BASE = () => process.env.OPEN_METEO_BASE;
const GEOCODING = () => `${BASE() || "https://geocoding-api.open-meteo.com"}/v1/search`;
const FORECAST = () => `${BASE() || "https://api.open-meteo.com"}/v1/forecast`;
const TIMEOUT_MS = 8000;

interface Place {
  name: string;
  latitude: number;
  longitude: number;
}

// Кеш в памяти: координаты места — на сутки, прогноз — на час.
const places = new Map<string, { at: number; place: Place | null }>();
const forecasts = new Map<string, { at: number; daily: Record<string, unknown> }>();
const PLACE_TTL = 24 * 60 * 60 * 1000;
const FORECAST_TTL = 60 * 60 * 1000;

function remember<V>(cache: Map<string, V>, key: string, value: V) {
  if (cache.size > 500) cache.clear();
  cache.set(key, value);
}

async function getJson(url: string): Promise<Record<string, unknown>> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
  return res.json();
}

async function searchPlace(name: string, lang: string): Promise<Place | null> {
  const url = `${GEOCODING()}?${new URLSearchParams({ name, count: "1", language: lang, format: "json" })}`;
  const data = await getJson(url);
  const found = Array.isArray(data.results) ? data.results[0] : undefined;
  if (!found || typeof found.latitude !== "number" || typeof found.longitude !== "number") return null;
  const parts = [found.name, found.admin1, found.country].filter(
    (p, i, all): p is string => typeof p === "string" && !!p && all.indexOf(p) === i
  );
  return { name: parts.join(", "), latitude: found.latitude, longitude: found.longitude };
}

// Поиск по названию места. «Селигер, Тверская обл.» целиком не найдётся — тогда ищем
// по части до первой запятой.
export async function findPlace(query: string, lang: string): Promise<Place | null> {
  const key = `${lang}:${query.toLowerCase()}`;
  const cached = places.get(key);
  if (cached && Date.now() - cached.at < PLACE_TTL) return cached.place;
  let place = await searchPlace(query, lang);
  const head = query.split(",")[0].trim();
  if (!place && head && head !== query) place = await searchPlace(head, lang);
  remember(places, key, { at: Date.now(), place });
  return place;
}

export async function dailyForecast(place: Place): Promise<Record<string, unknown>> {
  const key = `${place.latitude.toFixed(3)},${place.longitude.toFixed(3)}`;
  const cached = forecasts.get(key);
  if (cached && Date.now() - cached.at < FORECAST_TTL) return cached.daily;
  const params = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    timezone: "auto",
    forecast_days: String(FORECAST_DAYS),
  });
  const data = await getJson(`${FORECAST()}?${params}`);
  const daily = data.daily && typeof data.daily === "object" ? (data.daily as Record<string, unknown>) : {};
  remember(forecasts, key, { at: Date.now(), daily });
  return daily;
}

// Прогноз на дни тусовки. Бросает ошибку, если Open-Meteo недоступен.
export async function eventWeather(
  place: string,
  start: string,
  end: string,
  today: string,
  lang: string
): Promise<Weather> {
  if (!place) return { status: "no_place" };
  if (!start) return { status: "no_dates" };
  const last = end && end >= start ? end : start;
  const window = forecastWindow(start, last, today);
  if (window !== "ok") return { status: window };
  const found = await findPlace(place, lang);
  if (!found) return { status: "not_found", query: place };
  const daily = await dailyForecast(found);
  const days = pickDays(daily, start, last);
  if (!days.length) {
    const times = Array.isArray(daily.time) ? (daily.time as string[]) : [];
    return { status: times.length && start > times[times.length - 1] ? "too_far" : "past" };
  }
  return { status: "ok", place: found.name, days, partial: days[days.length - 1].date < last };
}
