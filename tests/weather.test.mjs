// Прогноз погоды в разделе «Даты»: расчёты (src/lib/weather.ts) напрямую и маршрут
// /api/events/[id]/weather с поддельным Open-Meteo (tests/helpers.mjs).
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { forecastWindow, formatTemp, pickDays, weatherKind } from "../src/lib/weather.ts";
import { addDays, localDay } from "../src/lib/lifecycle.ts";
import { createBrowser } from "./browser.mjs";
import { addBlock, createApp, createEvent, people } from "./helpers.mjs";

describe("расчёты погоды", () => {
  test("значки по кодам WMO и температура со знаком", () => {
    assert.equal(weatherKind(0).key, "weather.clear");
    assert.equal(weatherKind(2).icon, "⛅");
    assert.equal(weatherKind(63).key, "weather.rain");
    assert.equal(weatherKind(81).key, "weather.rain");
    assert.equal(weatherKind(75).key, "weather.snow");
    assert.equal(weatherKind(96).key, "weather.thunder");
    assert.equal(weatherKind(-1).key, "weather.unknown");
    assert.deepEqual([21.4, -2.6, 0.2, -0.4, null].map(formatTemp), ["+21°", "−3°", "0°", "0°", "—"]);
  });

  test("прогноз спрашиваем только за 16 дней и не для прошедших", () => {
    const today = "2026-07-01";
    assert.equal(forecastWindow("2026-07-17", "2026-07-20", today), "ok");
    assert.equal(forecastWindow("2026-07-18", "2026-07-20", today), "too_far");
    assert.equal(forecastWindow("2026-06-25", "2026-06-30", today), "ok"); // день запаса на часовой пояс
    assert.equal(forecastWindow("2026-06-25", "2026-06-29", today), "past");
  });

  test("из ответа берутся только дни тусовки", () => {
    const daily = {
      time: ["2026-07-01", "2026-07-02", "2026-07-03"],
      weather_code: [0, 61, null],
      temperature_2m_max: [25, 18.5, null],
      temperature_2m_min: [14, 12, null],
      precipitation_probability_max: [0, 80],
    };
    assert.deepEqual(pickDays(daily, "2026-07-02", "2026-07-05"), [
      { date: "2026-07-02", code: 61, max: 18.5, min: 12, precipitation: 80 },
      { date: "2026-07-03", code: -1, max: null, min: null, precipitation: null },
    ]);
    assert.deepEqual(pickDays(undefined, "2026-07-01", "2026-07-02"), []);
  });
});

const app = await createApp();
const withScreen = await createBrowser(app);
let owner, boris;
const today = localDay(new Date());
const inDays = (n) => addDays(today, n);

before(async () => {
  await app.start();
  app.weather.today = today;
  app.weather.places.set("Осташков", {
    name: "Осташков",
    admin1: "Тверская область",
    country: "Россия",
    latitude: 57.15,
    longitude: 33.1,
  });
  owner = await app.login(people.owner);
  boris = await app.login(people.boris);
});

async function trip(title, config) {
  const event = await createEvent(owner, { title });
  await addBlock(owner, event, "date_place", config);
  return event;
}
const weatherOf = async (event, client = owner) => (await client.get(`${event.url}/weather`)).json;

describe("прогноз в разделе «Даты»", () => {
  test("дни тусовки в пределах 16 дней, место ищется по началу названия", async () => {
    const event = await trip("Селигер", {
      startDate: inDays(2),
      endDate: inDays(20),
      place: "Осташков, берег Селигера",
    });
    const weather = await weatherOf(event);
    assert.equal(weather.status, "ok");
    assert.equal(weather.place, "Осташков, Тверская область, Россия");
    assert.equal(weather.days.length, 14); // с 2-го по 15-й день
    assert.deepEqual(weather.days[0], { date: inDays(2), code: 61, max: 22, min: -2, precipitation: 10 });
    assert.equal(weather.partial, true);
    const search = app.weather.requests.filter((u) => u.pathname === "/v1/search").map((u) => u.searchParams.get("name"));
    assert.deepEqual(search, ["Осташков, берег Селигера", "Осташков"]);
    const forecast = app.weather.requests.find((u) => u.pathname === "/v1/forecast");
    assert.equal(forecast.searchParams.get("latitude"), "57.15");
    assert.equal(forecast.searchParams.get("forecast_days"), "16");

    // Повторно Open-Meteo не спрашиваем — ответы в кеше.
    const asked = app.weather.requests.length;
    assert.equal((await weatherOf(event)).status, "ok");
    assert.equal(app.weather.requests.length, asked);
  });

  test("далеко, прошло, нет места, место не найдено, чужая тусовка", async () => {
    const asked = app.weather.requests.length;
    const far = await trip("Новый год", { startDate: inDays(30), endDate: inDays(32), place: "Осташков" });
    assert.deepEqual(await weatherOf(far), { status: "too_far" });
    const past = await trip("Прошлое", { startDate: inDays(-10), endDate: inDays(-8), place: "Осташков" });
    assert.deepEqual(await weatherOf(past), { status: "past" });
    assert.equal(app.weather.requests.length, asked, "заранее понятно — Open-Meteo не спрашиваем");

    const nowhere = await trip("Где-то", { startDate: inDays(1), place: "" });
    assert.deepEqual(await weatherOf(nowhere), { status: "no_place" });
    const unknown = await trip("Неизвестно где", { startDate: inDays(1), place: "Тридевятое царство" });
    assert.deepEqual(await weatherOf(unknown), { status: "not_found", query: "Тридевятое царство" });
    assert.equal((await boris.get(`${unknown.url}/weather`)).status, 403);
  });

  test("Open-Meteo не отвечает — понятная ошибка", async () => {
    app.weather.fail = true;
    try {
      const event = await trip("Ржев", { startDate: inDays(1), place: "Ржев" });
      const res = await owner.get(`${event.url}/weather`);
      assert.equal(res.status, 502);
      assert.equal(res.json.error, "Не удалось получить прогноз погоды");
    } finally {
      app.weather.fail = false;
    }
  });

  test("на странице: дни с погодой, а для далёкой тусовки — подсказка", async () => {
    const near = await trip("Скоро", { startDate: inDays(1), endDate: inDays(2), place: "Осташков" });
    const far = await trip("Нескоро", { startDate: inDays(40), endDate: inDays(41), place: "Осташков" });
    // Первый заход открыл бы опросник — он уже позади.
    for (const e of [near, far]) assert.equal((await owner.post(`${e.url}/visit`)).status, 200);
    await withScreen({ client: owner }, async (s) => {
      await s.open(`/event/${near.id}/dates`);
      await s.waitForText("Погода · Осташков, Тверская область, Россия", "Пасмурно", "+21° / −1°", "осадки 5%");
      await s.open(`/event/${far.id}/dates`);
      await s.waitForText("Прогноз появится за 16 дней до начала.");
    });
  });
});
