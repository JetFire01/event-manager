// Раздел «Обзор»: src/lib/overview.ts напрямую, без сервера.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildOverview, formatAmount, formatDateRange as format } from "../src/lib/overview.ts";

let ids = 0;
const person = (id, nickname, { attending = "yes", answers = {} } = {}) => ({
  id: `p-${id}`,
  userId: id,
  attending,
  user: { id, nickname },
  surveyResponses: Object.entries(answers).map(([blockId, response]) => ({
    blockId,
    response: JSON.stringify(response),
  })),
});
const item = (name, data, claims = []) => ({
  id: `i-${++ids}`,
  name,
  data: JSON.stringify(data),
  claims: claims.map(([claimType, user]) => ({ id: `c-${++ids}`, claimType, user: user.user })),
});
const block = (type, items = [], config = {}) => ({
  id: type,
  type,
  title: type,
  config: JSON.stringify(config),
  items,
});

const gosha = person("g", "Гоша", {
  answers: { date_place: { startDate: "2026-07-06", endDate: "2026-07-26" } },
});
const owner = person("o", "Owner");
const anna = person("a", "Аня");

function trip() {
  return {
    participants: [gosha, owner, anna],
    blocks: [
      block("date_place", [], { startDate: "2026-07-06", endDate: "2026-07-26" }),
      block("transport", [
        item(
          "Шкода",
          { transportType: "car", totalSeats: 4, fuelBuyerUserId: "o", departureDate: "2026-07-06" },
          [["book_seat", gosha], ["book_seat", anna]]
        ),
        item("Поезд", { transportType: "other" }),
      ]),
      block("tent", [item("Палатка Ани", { totalSeats: 3 }, [["book_spot", anna], ["book_spot", gosha]])]),
      block("equipment", [
        item("Горелка", { itemMode: "bring", quantity: "1 шт" }, [["bring", gosha]]),
        item("Котелок", { itemMode: "bring" }, [["bring", anna]]),
      ]),
      block("food", [item("Гречка", { cost: 30, buyerUserId: "g", quantity: "3 кг" })]),
      block("film", [item("Плёнка", { cost: 20, buyerUserId: "o" }, [["opt_in", gosha], ["opt_in", anna]])]),
      block("pyrotechnics", [item("Фейерверк", {}, [["opt_in", anna]])]),
    ],
  };
}

describe("обзор: данные участника", () => {
  test("собирает дорогу, ночлег, вещи, покупки, активности и деньги", () => {
    const data = buildOverview(trip(), "g");
    assert.equal(data.attending, "yes");
    assert.deepEqual(data.dates, { start: "2026-07-06", end: "2026-07-26" });
    assert.deepEqual(data.ride, {
      name: "Шкода",
      driving: false,
      // Owner платит за бензин, но сам в машину не записан — его тут нет.
      companions: ["Аня"],
      seats: { taken: 2, total: 4 },
      departureDate: "2026-07-06",
    });
    assert.equal(data.selfTravel, false);
    assert.deepEqual(data.tent, { name: "Палатка Ани", neighbours: ["Аня"], spots: { taken: 2, total: 3 } });
    assert.deepEqual(data.bring, [{ name: "Горелка", quantity: "1 шт" }]);
    assert.deepEqual(data.buy, [
      { name: "Гречка", blockType: "food", blockTitle: "food", quantity: "3 кг", cost: 30, fuel: false },
    ]);
    assert.deepEqual(data.activities, [
      { name: "Плёнка", blockType: "film", blockTitle: "film", costPerPerson: 10 },
    ]);
    assert.equal(data.otherActivities, 1);
    // Еда 30 (платил Гоша) на троих, плёнка 20 (платил Owner) на Гошу и Аню:
    // Гоша +10, Owner +10, Аня −20 — Аня переводит по 10 каждому.
    assert.deepEqual(data.money, {
      balance: 10,
      paid: 30,
      share: 20,
      iOwe: [],
      owedToMe: [{ from: "Аня", amount: 10, sent: false }],
    });
  });

  test("водитель видит свою машину, только если записался в неё; бензин — в своих покупках", () => {
    const event = trip();
    const car = event.blocks[1].items[0];
    car.data = JSON.stringify({ ...JSON.parse(car.data), fuelCost: 60 });
    assert.equal(buildOverview(event, "o").ride, null);
    car.claims.push({ id: "c-owner", claimType: "book_seat", user: owner.user });
    const data = buildOverview(event, "o");
    assert.equal(data.ride.driving, true);
    assert.deepEqual(data.ride.companions, ["Гоша", "Аня"]);
    assert.deepEqual(data.ride.seats, { taken: 3, total: 4 });
    assert.deepEqual(
      data.buy.map((b) => [b.name, b.cost, b.fuel]),
      [["Шкода", 60, true], ["Плёнка", 20, false]]
    );
    assert.equal(data.otherActivities, 2);
  });

  test("должник видит, кому переводит", () => {
    const data = buildOverview(trip(), "a");
    assert.deepEqual(data.money.iOwe, [
      { to: "Гоша", toUserId: "g", amount: 10, sent: false },
      { to: "Owner", toUserId: "o", amount: 10, sent: false },
    ]);
    assert.equal(data.money.balance, -20);
    assert.equal(data.money.paid, 0);
    assert.equal(data.money.share, 20);
  });

  test("отмеченный перевод уменьшает долг и остаётся в списке как переведённый", () => {
    const event = { ...trip(), transfers: [{ id: "t1", fromUserId: "a", toUserId: "g", amount: 10 }] };
    const anna = buildOverview(event, "a").money;
    assert.deepEqual(anna.iOwe, [
      { to: "Owner", toUserId: "o", amount: 10, sent: false },
      { to: "Гоша", toUserId: "g", amount: 10, sent: true },
    ]);
    assert.equal(anna.balance, -10);
    assert.deepEqual(buildOverview(event, "g").money.owedToMe, [{ from: "Аня", amount: 10, sent: true }]);
    assert.equal(buildOverview(event, "g").money.balance, 0);
  });

  test("своим ходом, свои даты, не едет — без денег", () => {
    const event = trip();
    const transportId = event.blocks[1].id;
    const lone = person("l", "Лёша", {
      attending: "no",
      answers: { [transportId]: { mode: "self" }, date_place: { startDate: "2026-07-10", endDate: "2026-07-12" } },
    });
    event.participants.push(lone);
    const data = buildOverview(event, "l");
    assert.equal(data.attending, "no");
    assert.equal(data.ride, null);
    assert.equal(data.selfTravel, true);
    assert.equal(data.tent, null);
    assert.deepEqual(data.bring, []);
    assert.deepEqual(data.dates, { start: "2026-07-10", end: "2026-07-12" });
    assert.equal(data.money, null);
  });

  test("даты: из раздела «Даты», иначе из самой тусовки; чужой — null", () => {
    const bare = {
      startDate: "2026-08-10T00:00:00.000Z",
      endDate: null,
      participants: [person("x", "Икс", { attending: "maybe" })],
      blocks: [block("date_place", [], { startDate: "2026-09-01", endDate: "2026-09-03" })],
    };
    const data = buildOverview(bare, "x");
    assert.equal(data.attending, "unknown");
    assert.deepEqual(data.dates, { start: "2026-09-01", end: "2026-09-03" });
    bare.blocks = [block("date_place")];
    assert.deepEqual(buildOverview(bare, "x").dates, { start: "2026-08-10", end: "2026-08-10" });
    assert.equal(buildOverview({ ...bare, startDate: null }, "x").dates, null);
    assert.equal(buildOverview(bare, "nobody"), null);
  });

  test("битые данные не роняют обзор", () => {
    const event = trip();
    event.blocks[3].items[0].data = "{не json";
    assert.deepEqual(buildOverview(event, "g").bring, [{ name: "Горелка", quantity: "" }]);
  });
});

describe("обзор: форматирование", () => {
  test("суммы без валюты и лишних нулей", () => {
    assert.equal(formatAmount(38), "38");
    assert.equal(formatAmount(12.5), "12.5");
    assert.equal(formatAmount(-7.25), "−7.25");
    assert.equal(formatAmount(100), "100");
    assert.equal(formatAmount(-0.001), "0");
  });

  test("диапазон дат", () => {
    // Intl ставит узкие пробелы вокруг тире — сравниваем без них.
    const formatDateRange = (...args) => format(...args).replace(/\s/g, " ");
    assert.equal(formatDateRange("2026-07-06", "2026-07-26", "ru"), "6–26 июля");
    assert.equal(formatDateRange("2026-06-30", "2026-07-02", "ru"), "30 июня – 2 июля");
    assert.equal(formatDateRange("2026-07-06", "2026-07-06", "ru"), "6 июля");
    assert.equal(formatDateRange("2026-07-06", "2026-07-26", "en"), "6 – 26 July");
  });
});
