import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, before, describe, test } from "node:test";
import { createClient } from "@libsql/client";
import { addBlock, addItem, createApp, createEvent, people } from "./helpers.mjs";

const app = await createApp();
let users, owner, event, transport, tents;

before(async () => {
  await app.start();
  owner = await app.login(people.owner);
  event = await createEvent(owner);
  const anna = await app.login(people.anna);
  const gosha = await app.login(people.gosha);
  users = [owner, anna, gosha];
  for (const user of [anna, gosha]) await user.post("/api/events/join", { code: event.code });
  transport = await addBlock(owner, event, "transport");
  tents = await addBlock(owner, event, "tent");
});

const claim = (user, blockItemId, claimType) =>
  user.post(`${event.url}/claims`, { blockItemId, claimType });
const car = (totalSeats) =>
  addItem(owner, event, transport, "Машина", { transportType: "car", totalSeats });

async function claimsOf(itemId) {
  const { blocks } = (await owner.get(event.url)).json;
  return blocks.flatMap((b) => b.items).find((i) => i.id === itemId).claims;
}

// В каждую сторону можно ехать только в одном транспорте и жить в одном ночлеге за ночь,
// поэтому после каждого теста все высаживаются и выселяются (организатор может снять любую заявку).
async function leaveTransport() {
  const { blocks } = (await owner.get(event.url)).json;
  for (const item of blocks.filter((b) => b.id === transport || b.id === tents).flatMap((b) => b.items)) {
    for (const c of item.claims) await owner.del(`${event.url}/claims?claimId=${c.id}`);
  }
}
afterEach(leaveTransport);

// Все трое одновременно занимают последнее место.
async function race(itemId, claimType) {
  const results = await Promise.all(users.map((u) => claim(u, itemId, claimType)));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409]);
  assert.equal((await claimsOf(itemId)).length, 1);
}

test("последнее место в машине достаётся одному", async () => {
  for (let i = 0; i < 10; i++) {
    await race(await car(1), "book_seat");
    await leaveTransport();
  }
});

test("последнее место в палатке достаётся одному", async () => {
  for (let i = 0; i < 10; i++) {
    await race(await addItem(owner, event, tents, "Палатка", { totalSeats: 1 }), "book_spot");
    await leaveTransport();
  }
});

test("все места в машине — для записавшихся: водитель сам не сидит", async () => {
  const id = await addItem(owner, event, transport, "Машина", {
    transportType: "car",
    totalSeats: 2,
    buyerUserId: (await owner.me()).userId,
  });
  assert.deepEqual(await claimsOf(id), []);
  const statuses = [];
  for (const user of users) statuses.push((await claim(user, id, "book_seat")).status);
  assert.deepEqual(statuses, [200, 200, 409]);
});

test("повторная заявка не занимает второе место", async () => {
  const id = await car(2);
  assert.equal((await claim(owner, id, "book_seat")).status, 200);
  assert.equal((await claim(owner, id, "book_seat")).status, 200);
  assert.equal((await claimsOf(id)).length, 1);
});

test("освободившееся место можно занять", async () => {
  const id = await car(1);
  const [, anna, gosha] = users;
  const first = await claim(anna, id, "book_seat");
  assert.equal((await claim(gosha, id, "book_seat")).status, 409);
  await anna.del(`${event.url}/claims?claimId=${first.json.id}`);
  assert.equal((await claim(gosha, id, "book_seat")).status, 200);
});

test("по умолчанию палатка на двоих", async () => {
  const id = await addItem(owner, event, tents, "Палатка");
  const statuses = [];
  for (const user of users) statuses.push((await claim(user, id, "book_spot")).status);
  assert.deepEqual(statuses, [200, 200, 409]);
});

test("ночлег — один на каждую ночь", async () => {
  const [, anna] = users;
  const lodging = (name, checkInDate, checkOutDate) =>
    addItem(owner, event, tents, name, { kind: "hotel", totalSeats: 4, checkInDate, checkOutDate });
  const paris = await lodging("Париж", "2027-07-06", "2027-07-08");
  const berlin = await lodging("Берлин", "2027-07-08", "2027-07-10");
  const rome = await lodging("Рим", "2027-07-07", "2027-07-09");
  const tent = await addItem(owner, event, tents, "Палатка", { totalSeats: 4 });
  const late = await lodging("Хостел", "2027-07-10", "");

  const first = await claim(anna, paris, "book_spot");
  assert.equal(first.status, 200);
  // Выселение из Парижа 8-го, заселение в Берлин 8-го — ночи не пересекаются.
  assert.equal((await claim(anna, berlin, "book_spot")).status, 200);
  // Рим захватывает ночи и Парижа, и Берлина.
  const r = await claim(anna, rome, "book_spot");
  assert.equal(r.status, 409);
  assert.match(r.json.error, /В эти ночи вы уже живёте: «(Париж|Берлин)». Чтобы переселиться, сначала нажмите там «Не живу»/);
  // Палатка без дат — на все ночи.
  assert.equal((await claim(anna, tent, "book_spot")).status, 409);
  // Без даты выселения — с 10-го и до конца: с Берлином (до 10-го) не пересекается.
  assert.equal((await claim(anna, late, "book_spot")).status, 200);
  // Повторная запись в свой же ночлег — не ошибка.
  assert.equal((await claim(anna, paris, "book_spot")).status, 200);
  // У других людей свой выбор.
  assert.equal((await claim(owner, rome, "book_spot")).status, 200);
  // Транспорт ночлегу не мешает.
  assert.equal((await claim(anna, await car(2), "book_seat")).status, 200);

  // Отказалась от Парижа — Рим всё ещё пересекается с Берлином; отказалась и от него — можно.
  await anna.del(`${event.url}/claims?claimId=${first.json.id}`);
  assert.equal((await claim(anna, rome, "book_spot")).status, 409);
  const [inBerlin] = await claimsOf(berlin); // там живёт только Аня
  await anna.del(`${event.url}/claims?claimId=${inBerlin.id}`);
  assert.equal((await claim(anna, rome, "book_spot")).status, 200);
});

test("автобус без ограничения мест", async () => {
  const id = await addItem(owner, event, transport, "Автобус", { transportType: "other" });
  for (const user of users) assert.equal((await claim(user, id, "book_seat")).status, 200);
});

test("в одно время — только один транспорт", async () => {
  const [, anna] = users;
  const leg = (name, data) => addItem(owner, event, transport, name, { transportType: "other", ...data });
  const train = await leg("Электричка", { departureDate: "2027-07-01", startTime: "08:00", arrivalTime: "12:00" });
  const car = await leg("Нива", { transportType: "car", departureDate: "2027-07-01", startTime: "10:00" });
  const bus = await leg("Автобус", { departureDate: "2027-07-01", startTime: "13:00" });
  const plane = await leg("Самолёт", { departureDate: "2027-07-05" });
  const undated = await leg("Хайлюкс", { transportType: "car" });

  const first = await claim(anna, train, "book_seat");
  assert.equal(first.status, 200);
  // Машина выезжает, пока Аня ещё в электричке; транспорт без даты пересекается со всем.
  for (const id of [car, undated]) {
    const r = await claim(anna, id, "book_seat");
    assert.equal(r.status, 409);
    assert.match(r.json.error, /В это время вы уже едете: «Электричка»/);
  }
  // После прибытия и в другой день — можно.
  assert.equal((await claim(anna, bus, "book_seat")).status, 200);
  assert.equal((await claim(anna, plane, "book_seat")).status, 200);
  // Повторная запись в свой же транспорт — не ошибка.
  assert.equal((await claim(anna, train, "book_seat")).status, 200);

  // Отказалась от электрички — можно пересесть в машину.
  await anna.del(`${event.url}/claims?claimId=${first.json.id}`);
  assert.equal((await claim(anna, car, "book_seat")).status, 200);
  // У других людей свой выбор.
  assert.equal((await claim(owner, train, "book_seat")).status, 200);
});

test("переезды в один день: без времени — весь день, со временем — момент выезда", async () => {
  const [, anna] = users;
  const leg = (name, data) => addItem(owner, event, transport, name, { transportType: "other", ...data });
  const morning = await leg("Утренний", { departureDate: "2027-08-01", startTime: "09:00" });
  const evening = await leg("Вечерний", { departureDate: "2027-08-01", startTime: "19:00" });
  const someTime = await leg("Когда-то", { departureDate: "2027-08-01" });
  assert.equal((await claim(anna, morning, "book_seat")).status, 200);
  assert.equal((await claim(anna, evening, "book_seat")).status, 200);
  assert.equal((await claim(anna, someTime, "book_seat")).status, 409);
});

describe("миграция: водителей записывают в их машины", () => {
  const migrations = new URL("../prisma/migrations/", import.meta.url).pathname;
  const NAME = "20261205235000_seat_drivers";
  const sql = (name) => readFileSync(join(migrations, name, "migration.sql"), "utf8");

  test("в каждую сторону — в одну машину, чужое и уже занятое не трогается", async () => {
    const dir = mkdtempSync(join(process.env.TUSOVKA_TEST_DIR, "migration-"));
    const db = createClient({ url: `file:${join(dir, "old.db")}` });
    try {
      const earlier = readdirSync(migrations).filter((m) => /^\d/.test(m) && m < NAME).sort();
      for (const m of earlier) await db.executeMultiple(sql(m));

      const at = "2026-12-01T00:00:00.000+00:00";
      const run = (text, ...args) => db.execute({ sql: text, args });
      for (const u of ["petya", "vasya", "stranger"]) {
        await run(`INSERT INTO "User" ("id", "nickname") VALUES (?, ?)`, u, u);
      }
      for (const e of ["e1", "e2"]) {
        await run(`INSERT INTO "Event" ("id", "title", "createdBy", "updatedAt") VALUES (?, ?, 'petya', ?)`, e, e, at);
        await run(`INSERT INTO "Block" ("id", "eventId", "type", "title", "config", "sortOrder", "updatedAt")
                   VALUES (?, ?, 'transport', 'Транспорт', '{}', 0, ?)`, `t-${e}`, e, at);
      }
      for (const [e, u] of [["e1", "petya"], ["e1", "vasya"], ["e2", "petya"]]) {
        await run(`INSERT INTO "Participant" ("id", "eventId", "userId", "updatedAt") VALUES (?, ?, ?, ?)`, `${e}-${u}`, e, u, at);
      }
      const item = (id, eventId, sortOrder, data) =>
        run(`INSERT INTO "BlockItem" ("id", "blockId", "name", "data", "sortOrder", "updatedAt") VALUES (?, ?, ?, ?, ?, ?)`,
          id, `t-${eventId}`, id, JSON.stringify(data), sortOrder, at);
      const car = (data) => ({ transportType: "car", totalSeats: 4, ...data });
      // Петя зарегистрировал три машины: две «туда», одну «туда-обратно».
      await item("niva", "e1", 0, car({ fuelBuyerUserId: "petya" }));
      await item("skoda", "e1", 1, car({ fuelBuyerUserId: "petya" }));
      await item("hilux", "e1", 2, car({ fuelBuyerUserId: "petya", direction: "both" }));
      // Вася обратно уже едет автобусом — в свою машину «обратно» его не сажаем.
      await item("bus", "e1", 3, { transportType: "other", direction: "back" });
      await item("lada", "e1", 4, car({ fuelBuyerUserId: "vasya", direction: "back" }));
      // Вася записан пассажиром в свою же машину — второй записи не будет.
      await item("uaz", "e1", 5, car({ fuelBuyerUserId: "vasya" }));
      // Не участник, только ник, без водителя, не машина.
      await item("stranger", "e1", 6, car({ fuelBuyerUserId: "stranger" }));
      await item("legacy", "e1", 7, car({ fuelBuyerName: "petya" }));
      await item("nobody", "e1", 8, car({}));
      await item("train", "e1", 9, { transportType: "other", fuelBuyerUserId: "vasya" });
      // Другая тусовка считается отдельно.
      await item("e2-car", "e2", 0, car({ fuelBuyerUserId: "petya", direction: "both" }));
      const claim = (id, itemId, userId, claimType) =>
        run(`INSERT INTO "Claim" ("id", "blockItemId", "userId", "claimType", "updatedAt") VALUES (?, ?, ?, ?, ?)`,
          id, itemId, userId, claimType, at);
      await claim("c-bus", "bus", "vasya", "book_seat");
      await claim("c-uaz", "uaz", "vasya", "book_seat");

      await db.executeMultiple(sql(NAME));

      const rows = (await db.execute(`SELECT "blockItemId", "userId", "claimType", "data" FROM "Claim"
                                     ORDER BY "blockItemId", "claimType"`)).rows;
      assert.deepEqual(
        rows.map((r) => [r.blockItemId, r.userId, r.claimType]),
        [
          ["bus", "vasya", "book_seat"],
          ["e2-car", "petya", "book_seat"],
          ["e2-car", "petya", "book_seat_back"],
          ["hilux", "petya", "book_seat_back"],
          ["niva", "petya", "book_seat"],
          ["uaz", "vasya", "book_seat"],
        ]
      );
      assert.ok(rows.every((r) => r.data === "{}"));
    } finally {
      db.close();
    }
  });
});

describe("миграция: «туда и обратно» — два переезда, бензин — цена", () => {
  const migrations = new URL("../prisma/migrations/", import.meta.url).pathname;
  const NAME = "20261210100000_transport_legs";
  const sql = (name) => readFileSync(join(migrations, name, "migration.sql"), "utf8");

  test("обратный переезд, записи, половины бензина и старые поля", async () => {
    const dir = mkdtempSync(join(process.env.TUSOVKA_TEST_DIR, "migration-"));
    const db = createClient({ url: `file:${join(dir, "old.db")}` });
    try {
      const earlier = readdirSync(migrations).filter((m) => /^\d/.test(m) && m < NAME).sort();
      for (const m of earlier) await db.executeMultiple(sql(m));

      const at = "2026-12-01T00:00:00.000+00:00";
      const run = (text, ...args) => db.execute({ sql: text, args });
      for (const u of ["petya", "vasya"]) await run(`INSERT INTO "User" ("id", "nickname") VALUES (?, ?)`, u, u);
      await run(`INSERT INTO "Event" ("id", "title", "createdBy", "updatedAt") VALUES ('e1', 'e1', 'petya', ?)`, at);
      await run(`INSERT INTO "Block" ("id", "eventId", "type", "title", "config", "sortOrder", "updatedAt")
                 VALUES ('t', 'e1', 'transport', 'Транспорт', '{}', 0, ?)`, at);
      await run(`INSERT INTO "Block" ("id", "eventId", "type", "title", "config", "sortOrder", "updatedAt")
                 VALUES ('a', 'e1', 'activities', 'Активности', '{}', 1, ?)`, at);
      const item = (id, blockId, data) =>
        run(`INSERT INTO "BlockItem" ("id", "blockId", "name", "data", "sortOrder", "updatedAt") VALUES (?, ?, ?, ?, 0, ?)`,
          id, blockId, id, JSON.stringify(data), at);
      await item("hilux", "t", {
        transportType: "car", direction: "both", totalSeats: 4, startPlace: "Минск", departureDate: "2027-07-01",
        startTime: "07:00", backDate: "2027-07-08", backTime: "10:00", backPlace: "Нарочь",
        fuelCost: 100.05, fuelBuyerUserId: "petya", fuelBuyerName: "petya", sharedFuel: true, driverPays: false,
      });
      await item("niva", "t", { transportType: "car", direction: "back", departureDate: "2027-07-08", fuelCost: 50, fuelBuyerUserId: "vasya" });
      await item("train", "t", { transportType: "other", direction: "there", cost: 30, buyerUserId: "vasya" });
      await item("kayak", "a", { direction: "both", fuelCost: 10 });
      const claim = (id, itemId, userId, claimType) =>
        run(`INSERT INTO "Claim" ("id", "blockItemId", "userId", "claimType", "updatedAt") VALUES (?, ?, ?, ?, ?)`,
          id, itemId, userId, claimType, at);
      await claim("c1", "hilux", "petya", "book_seat");
      await claim("c2", "hilux", "petya", "book_seat_back");
      await claim("c3", "hilux", "vasya", "book_seat_back");
      await claim("c4", "niva", "petya", "book_seat_back");

      await db.executeMultiple(sql(NAME));

      const data = async (id) =>
        JSON.parse((await db.execute({ sql: `SELECT "data" FROM "BlockItem" WHERE "id" = ?`, args: [id] })).rows[0].data);
      assert.deepEqual(await data("hilux"), {
        transportType: "car", totalSeats: 4, startPlace: "Минск", departureDate: "2027-07-01", startTime: "07:00",
        toPlace: "Нарочь", cost: 50.03, buyerUserId: "petya", buyerName: "petya",
      });
      assert.deepEqual(await data("hilux_back"), {
        transportType: "car", totalSeats: 4, startPlace: "Нарочь", departureDate: "2027-07-08", startTime: "10:00",
        toPlace: "Минск", cost: 50.02, buyerUserId: "petya", buyerName: "petya",
      });
      assert.deepEqual(await data("niva"), { transportType: "car", departureDate: "2027-07-08", cost: 50, buyerUserId: "vasya" });
      assert.deepEqual(await data("train"), { transportType: "other", cost: 30, buyerUserId: "vasya" });
      // Другие разделы не трогаются.
      assert.deepEqual(await data("kayak"), { direction: "both", fuelCost: 10 });

      const rows = (await db.execute(`SELECT "id", "blockItemId", "userId", "claimType" FROM "Claim" ORDER BY "id"`)).rows;
      assert.deepEqual(
        rows.map((r) => [r.id, r.blockItemId, r.userId, r.claimType]),
        [
          ["c1", "hilux", "petya", "book_seat"],
          ["c2", "hilux_back", "petya", "book_seat"],
          ["c3", "hilux_back", "vasya", "book_seat"],
        ]
      );
    } finally {
      db.close();
    }
  });
});
