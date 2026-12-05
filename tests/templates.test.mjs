import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { before, describe, test } from "node:test";
import { createClient } from "@libsql/client";
import { createApp, people } from "./helpers.mjs";
import { activitySummary, lodgingSummary, transportSummary } from "../src/lib/template-summary.ts";

// Справочники шаблонов транспорта, ночлега и активностей (главная → «Шаблоны»).

const app = await createApp();
let owner, anna;

before(async () => {
  await app.start();
  owner = await app.login(people.owner);
  anna = await app.login(people.anna);
});

const omit = (row, ...keys) => Object.fromEntries(Object.entries(row).filter(([k]) => !keys.includes(k)));
const fields = (row) => omit(row, "id", "createdBy", "createdAt", "updatedAt");

describe("справочники шаблонов", () => {
  test("без входа закрыты", async () => {
    const guest = app.client();
    for (const url of ["/api/transport-templates", "/api/lodging-templates", "/api/activity-templates"]) {
      for (const [method, path, body] of [
        ["GET", url],
        ["POST", url, { name: "Шкода", kind: "car", seats: 5 }],
        ["PATCH", `${url}/any`, { name: "Шкода" }],
        ["DELETE", `${url}/any`],
      ]) {
        assert.equal((await guest.call(method, path, body)).status, 401, `${method} ${path}`);
      }
    }
  });

  test("транспорт: создание, проверки, у «другого» мест нет", async () => {
    const url = "/api/transport-templates";
    const car = await owner.post(url, { kind: "car", name: "  Шкода Пети ", seats: 5, notes: "  " });
    assert.equal(car.status, 201);
    assert.deepEqual(fields(car.json), { kind: "car", name: "Шкода Пети", seats: 5, notes: null });
    assert.equal(car.json.createdBy, (await owner.me()).userId);

    const train = await owner.post(url, { kind: "other", name: "Поезд Женева → Безансон", seats: 40, notes: "~3 ч 20 мин" });
    assert.equal(train.status, 201);
    assert.deepEqual(fields(train.json), { kind: "other", name: "Поезд Женева → Безансон", seats: null, notes: "~3 ч 20 мин" });

    // Тип по умолчанию — машина.
    const golf = await anna.post(url, { name: "Гольф Ани", seats: 5 });
    assert.equal(golf.json.kind, "car");

    for (const [body, error] of [
      [{ kind: "car", name: "А", seats: 4 }, "Название должно содержать минимум 2 символа"],
      [{ kind: "bus", name: "Автобус", seats: 4 }, "Неизвестный тип транспорта"],
      [{ kind: "car", name: "Без мест" }, "Укажите количество мест"],
      [{ kind: "car", name: "Ноль мест", seats: 0 }, "Мест — целое число от 1 до 999"],
      [{ kind: "car", name: "Дробь", seats: 2.5 }, "Мест — целое число от 1 до 999"],
      [{ kind: "car", name: "Строкой", seats: "5" }, "Мест — целое число от 1 до 999"],
      [{ kind: "car", name: "Много", seats: 1000 }, "Мест — целое число от 1 до 999"],
      [{ kind: "car", name: "Заметка", seats: 4, notes: 5 }, "Примечания и описание должны быть текстом"],
    ]) {
      const res = await owner.post(url, body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(res.json.error, error);
    }
    assert.equal((await owner.post(url, [1, 2])).status, 400);

    const dup = await anna.post(url, { kind: "other", name: "шкода пети" });
    assert.equal(dup.status, 409);
    assert.equal(dup.json.error, "Шаблон с таким названием уже есть");
  });

  test("транспорт: список по алфавиту, правка частичная, удаление", async () => {
    const url = "/api/transport-templates";
    const list = (await anna.get(url)).json;
    assert.deepEqual(list.map((t) => t.name), ["Гольф Ани", "Поезд Женева → Безансон", "Шкода Пети"]);
    const [golf, train, skoda] = list;

    // Любой вошедший правит чужое; не присланные поля остаются.
    const notes = await anna.patch(`${url}/${skoda.id}`, { notes: "багажник на крыше" });
    assert.equal(notes.status, 200);
    assert.deepEqual(fields(notes.json), { kind: "car", name: "Шкода Пети", seats: 5, notes: "багажник на крыше" });

    // Машина → «другое»: места сбрасываются; обратно без мест — нельзя.
    const other = await owner.patch(`${url}/${golf.id}`, { kind: "other" });
    assert.equal(other.json.seats, null);
    assert.equal((await owner.patch(`${url}/${golf.id}`, { kind: "car" })).json.error, "Укажите количество мест");
    assert.equal((await owner.patch(`${url}/${golf.id}`, { kind: "car", seats: 4 })).json.seats, 4);

    // Своё же название в другом регистре — можно, чужое — 409.
    assert.equal((await owner.patch(`${url}/${skoda.id}`, { name: "ШКОДА ПЕТИ" })).status, 200);
    assert.equal((await owner.patch(`${url}/${skoda.id}`, { name: "поезд женева → безансон" })).status, 409);
    assert.equal((await owner.patch(`${url}/${skoda.id}`, "текст")).status, 400);
    assert.equal((await owner.patch(`${url}/missing`, { name: "Нет такого" })).status, 404);

    assert.deepEqual((await anna.del(`${url}/${train.id}`)).json, { ok: true });
    const again = await anna.del(`${url}/${train.id}`);
    assert.equal(again.status, 404);
    assert.equal(again.json.error, "Шаблон не найден");
    assert.deepEqual((await owner.get(url)).json.map((t) => t.name), ["Гольф Ани", "ШКОДА ПЕТИ"]);
  });

  test("ночлег: места обязательны, цена необязательна", async () => {
    const url = "/api/lodging-templates";
    const hubba = await owner.post(url, { name: "Палатка Хаба", seats: 3 });
    assert.equal(hubba.status, 201);
    assert.deepEqual(fields(hubba.json), { name: "Палатка Хаба", seats: 3, price: null, notes: null });

    const big = await owner.post(url, { name: "Палатка кемпинга", seats: 6, price: 40.005, notes: " у озера " });
    assert.deepEqual(fields(big.json), { name: "Палатка кемпинга", seats: 6, price: 40.01, notes: "у озера" });

    for (const [body, error] of [
      [{ name: "Гамак" }, "Укажите количество мест"],
      [{ name: "Гамак", seats: 1, price: -1 }, "Некорректная цена"],
      [{ name: "Гамак", seats: 1, price: "10" }, "Некорректная цена"],
    ]) {
      assert.equal((await owner.post(url, body)).json.error, error);
    }
    assert.equal((await owner.post(url, { name: "Гамак", seats: 1, price: 0 })).json.price, 0);
    assert.equal((await owner.post(url, { name: "ПАЛАТКА ХАБА", seats: 2 })).status, 409);

    const cleared = await owner.patch(`${url}/${big.json.id}`, { price: null, notes: "" });
    assert.deepEqual(fields(cleared.json), { name: "Палатка кемпинга", seats: 6, price: null, notes: null });
    assert.deepEqual((await owner.get(url)).json.map((t) => t.name), ["Гамак", "Палатка кемпинга", "Палатка Хаба"]);
  });

  test("активности: всё, кроме названия, необязательно", async () => {
    const url = "/api/activity-templates";
    const sauna = await owner.post(url, { name: "Сауна на берегу" });
    assert.deepEqual(fields(sauna.json), { name: "Сауна на берегу", description: null, seats: null, price: null });

    const rafting = await anna.post(url, { name: "Рафтинг", description: " Инструктор, 3 часа ", seats: 24, price: 45 });
    assert.deepEqual(fields(rafting.json), { name: "Рафтинг", description: "Инструктор, 3 часа", seats: 24, price: 45 });

    assert.equal((await owner.post(url, { name: "Экскурсия", seats: 0 })).json.error, "Мест — целое число от 1 до 999");
    assert.equal((await owner.post(url, { name: "рафтинг" })).status, 409);
    const patched = await owner.patch(`${url}/${rafting.json.id}`, { seats: null, price: 0 });
    assert.deepEqual([patched.json.seats, patched.json.price, patched.json.description], [null, 0, "Инструктор, 3 часа"]);
    assert.deepEqual((await owner.get(url)).json.map((t) => t.name), ["Рафтинг", "Сауна на берегу"]);
  });

  test("одинаковые названия в разных справочниках не мешают друг другу", async () => {
    const name = "Байдарка";
    assert.equal((await owner.post("/api/transport-templates", { kind: "other", name })).status, 201);
    assert.equal((await owner.post("/api/activity-templates", { name })).status, 201);
    assert.equal((await owner.post("/api/lodging-templates", { name, seats: 2 })).status, 201);
  });

  test("шаблоны событий — по алфавиту", async () => {
    for (const name of ["Сплав", "Барбекю", "яхта"]) {
      assert.equal((await owner.post("/api/event-templates", { name, equipmentItems: [] })).status, 201);
    }
    const names = (await owner.get("/api/event-templates")).json.map((t) => t.name);
    assert.deepEqual(names.filter((n) => ["Сплав", "Барбекю", "яхта"].includes(n)), ["Барбекю", "Сплав", "яхта"]);
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, "ru", { sensitivity: "base" })));
  });
});

describe("подписи строк", () => {
  const car = (seats, notes = null) => ({ id: "1", kind: "car", name: "М", seats, notes });

  test("транспорт", () => {
    assert.equal(transportSummary(car(5), "ru"), "машина · 5 мест");
    assert.equal(transportSummary(car(1), "ru"), "машина · 1 место");
    assert.equal(transportSummary(car(3, "Багажник на крыше"), "ru"), "машина · 3 места · багажник на крыше");
    assert.equal(
      transportSummary({ id: "2", kind: "other", name: "П", seats: null, notes: "~3 ч 20 мин" }, "ru"),
      "другое · без мест · ~3 ч 20 мин"
    );
    assert.equal(transportSummary(car(1), "en"), "car · 1 seat");
  });

  test("ночлег", () => {
    const lodging = (seats, price = null, notes = null) => ({ id: "1", name: "П", seats, price, notes });
    assert.equal(lodgingSummary(lodging(3), "ru"), "3 места");
    assert.equal(lodgingSummary(lodging(6, 40), "ru"), "6 мест · 40 за поездку");
    assert.equal(lodgingSummary(lodging(21, 12.5, "у озера"), "ru"), "21 место · 12.5 за поездку · у озера");
    assert.equal(lodgingSummary(lodging(2, 0), "ru"), "2 места");
    assert.equal(lodgingSummary(lodging(6, 40), "en"), "6 seats · 40 per trip");
  });

  test("активности", () => {
    const activity = (description, seats, price) => ({ id: "1", name: "А", description, seats, price });
    assert.equal(activitySummary(activity("Инструктор, 3 часа", 24, 45), "ru"), "инструктор, 3 часа · до 24 человек · 45 с человека");
    assert.equal(activitySummary(activity(null, 21, null), "ru"), "до 21 человека · бесплатно");
    assert.equal(activitySummary(activity("ГЭС", null, 0), "ru"), "ГЭС · бесплатно");
    assert.equal(activitySummary(activity(null, 1, 10), "en"), "up to 1 person · 10 per person");
  });
});

describe("миграция справочников шаблонов", () => {
  const migrations = new URL("../prisma/migrations/", import.meta.url).pathname;
  const NAME = "20261205220000_template_directories";
  const sql = (name) => readFileSync(join(migrations, name, "migration.sql"), "utf8");

  test("создаёт три пустые таблицы и не трогает остальное", async () => {
    const dir = mkdtempSync(join(process.env.TUSOVKA_TEST_DIR, "migration-"));
    const db = createClient({ url: `file:${join(dir, "old.db")}` });
    try {
      const earlier = readdirSync(migrations).filter((m) => /^\d/.test(m) && m < NAME).sort();
      for (const m of earlier) await db.executeMultiple(sql(m));
      await db.execute(`INSERT INTO "Dish" ("id", "name", "ingredients", "createdBy", "updatedAt")
                        VALUES ('d', 'Плов', '[]', 'u', '2026-12-01T00:00:00.000+00:00')`);

      await db.executeMultiple(sql(NAME));

      for (const table of ["TransportTemplate", "LodgingTemplate", "ActivityTemplate"]) {
        assert.equal((await db.execute(`SELECT COUNT(*) AS n FROM "${table}"`)).rows[0].n, 0, table);
      }
      assert.equal((await db.execute(`SELECT "name" FROM "Dish"`)).rows[0].name, "Плов");

      // Тип транспорта по умолчанию — машина, дата создания ставится сама.
      await db.execute(`INSERT INTO "TransportTemplate" ("id", "name", "createdBy", "updatedAt")
                        VALUES ('t', 'Шкода', 'u', '2026-12-05T00:00:00.000+00:00')`);
      const row = (await db.execute(`SELECT "kind", "seats", "createdAt" FROM "TransportTemplate"`)).rows[0];
      assert.equal(row.kind, "car");
      assert.equal(row.seats, null);
      assert.ok(row.createdAt);
      // У ночлега места обязательны.
      await assert.rejects(
        db.execute(`INSERT INTO "LodgingTemplate" ("id", "name", "createdBy", "updatedAt")
                    VALUES ('l', 'Палатка', 'u', '2026-12-05T00:00:00.000+00:00')`)
      );
    } finally {
      db.close();
    }
  });
});
