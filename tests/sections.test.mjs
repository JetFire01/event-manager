import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { before, describe, test } from "node:test";
import { createClient } from "@libsql/client";
import { dateRuns, placesConfig, placesOn, tripPlaces } from "../src/lib/places.ts";
import { buildLodging } from "../src/lib/lodging.ts";
import { addItem, createApp, createEvent, people } from "./helpers.mjs";

// Разделы страницы тусовки: блоки, которые есть у каждой тусовки.
const SECTIONS = ["date_place", "transport", "tent", "equipment", "food", "menu", "alcohol", "activities", "afterparty"];
// Разделы, которые дописывала миграция 20261204000000_event_sections (алкоголь — позже).
const OLD_SECTIONS = SECTIONS.filter((t) => t !== "alcohol");

const app = await createApp();
let owner, anna, boris;

before(async () => {
  await app.start();
  owner = await app.login(people.owner);
  anna = await app.login(people.anna);
  boris = await app.login(people.boris);
});

// Тусовка организатора, к которой присоединились Аня и Борис.
async function trio(title) {
  const event = await createEvent(owner, { title });
  for (const c of [anna, boris]) assert.equal((await c.post("/api/events/join", { code: event.code })).status, 201);
  const { blocks } = (await owner.get(event.url)).json;
  const blockId = (type) => blocks.find((b) => b.type === type).id;
  return { ...event, blockId };
}
const idOf = async (client) => (await client.me()).userId;

describe("разделы тусовки", () => {
  test("новая тусовка сразу получает все разделы, по одному", async () => {
    const event = await createEvent(owner, { title: "Без шаблона" });
    const { blocks } = (await owner.get(event.url)).json;
    assert.deepEqual(blocks.map((b) => b.type), SECTIONS);
    assert.ok(blocks.every((b) => b.items.length === 0 && b.config === "{}"));
  });

  test("шаблон добавляет только вещи по умолчанию, разделы не выбирает", async () => {
    const template = await owner.post("/api/event-templates", {
      name: "Сплав",
      blockTypes: ["menu"],
      equipmentItems: [
        { name: " Весло ", quantity: "2 шт", itemMode: "bring" },
        { name: "Гермомешок", itemMode: "buy" },
        { name: "  " },
      ],
    });
    assert.equal(template.status, 201, template.text);
    assert.ok(!("blockTypes" in template.json));

    const event = await createEvent(owner, { eventTypeId: template.json.id });
    const { blocks } = (await owner.get(event.url)).json;
    assert.deepEqual(blocks.map((b) => b.type), SECTIONS);
    const equipment = blocks.find((b) => b.type === "equipment");
    assert.deepEqual(
      equipment.items.map((it) => [it.name, JSON.parse(it.data)]),
      [
        ["Весло", { itemMode: "bring", quantity: "2 шт" }],
        ["Гермомешок", { itemMode: "buy" }],
      ]
    );
  });
});

describe("миграция разделов", () => {
  const migrations = new URL("../prisma/migrations/", import.meta.url).pathname;
  const SECTIONS_MIGRATION = "20261204000000_event_sections";
  const sql = (name) => readFileSync(join(migrations, name, "migration.sql"), "utf8");

  test("старым тусовкам дописываются недостающие разделы, данные не трогаются", async () => {
    const dir = mkdtempSync(join(process.env.TUSOVKA_TEST_DIR, "migration-"));
    const db = createClient({ url: `file:${join(dir, "old.db")}` });
    try {
      const earlier = readdirSync(migrations)
        .filter((m) => /^\d/.test(m) && m < SECTIONS_MIGRATION)
        .sort();
      for (const m of earlier) await db.executeMultiple(sql(m));

      const at = "2026-06-01T00:00:00.000+00:00";
      await db.execute({
        sql: `INSERT INTO "EventTemplate" ("id", "name", "blockTypes", "createdBy", "updatedAt")
              VALUES ('tpl', 'Шаблон', '["food"]', 'u1', ?)`,
        args: [at],
      });
      for (const id of ["old", "empty"]) {
        await db.execute({
          sql: `INSERT INTO "Event" ("id", "title", "createdBy", "updatedAt") VALUES (?, ?, 'u1', ?)`,
          args: [id, `Тусовка ${id}`, at],
        });
      }
      const block = (id, eventId, type, title, sortOrder, config = "{}") =>
        db.execute({
          sql: `INSERT INTO "Block" ("id", "eventId", "type", "title", "config", "sortOrder", "updatedAt")
                VALUES (?, ?, ?, ?, ?, ?, ?)`,
          args: [id, eventId, type, title, config, sortOrder, at],
        });
      await block("b-food", "old", "food", "Еда", 0, '{"x":1}');
      await block("b-film", "old", "film", "Плёнка", 1);
      await block("b-tent", "old", "tent", "Мои палатки", 5);

      await db.executeMultiple(sql(SECTIONS_MIGRATION));

      const rows = async (eventId) =>
        (await db.execute({
          sql: `SELECT "id", "type", "title", "config", "sortOrder", "updatedAt" FROM "Block"
                WHERE "eventId" = ? ORDER BY "sortOrder", "type"`,
          args: [eventId],
        })).rows;

      const old = await rows("old");
      // Свои блоки остались как были, недостающие разделы — после них.
      assert.deepEqual(
        old.slice(0, 3).map((r) => [r.id, r.type, r.title, r.config, r.sortOrder]),
        [
          ["b-food", "food", "Еда", '{"x":1}', 0],
          ["b-film", "film", "Плёнка", "{}", 1],
          ["b-tent", "tent", "Мои палатки", "{}", 5],
        ]
      );
      const added = old.slice(3);
      assert.deepEqual(
        added.map((r) => r.type),
        OLD_SECTIONS.filter((t) => !["food", "tent"].includes(t))
      );
      assert.ok(added.every((r) => r.sortOrder > 5 && r.config === "{}"));
      assert.ok(added.every((r) => /^c[0-9a-f]{24}$/.test(r.id)));
      assert.ok(added.every((r) => !Number.isNaN(Date.parse(r.updatedAt))));

      const empty = await rows("empty");
      assert.deepEqual(empty.map((r) => r.type), OLD_SECTIONS);
      assert.deepEqual(empty.map((r) => r.title), [
        "Дата и место",
        "Транспорт",
        "Палатки и ночлег",
        "Материалы и оснастка",
        "Еда и продукты",
        "Меню",
        "События и мероприятия",
        "Комментарии афтепати",
      ]);

      const columns = (await db.execute(`PRAGMA table_info("EventTemplate")`)).rows.map((r) => r.name);
      assert.ok(!columns.includes("blockTypes"));
      assert.equal((await db.execute(`SELECT "name" FROM "EventTemplate"`)).rows[0].name, "Шаблон");
    } finally {
      db.close();
    }
  });

  test("старым тусовкам дописывается «Алкоголь», если его нет", async () => {
    const ALCOHOL_MIGRATION = "20261205210000_alcohol_block";
    const dir = mkdtempSync(join(process.env.TUSOVKA_TEST_DIR, "migration-"));
    const db = createClient({ url: `file:${join(dir, "old.db")}` });
    try {
      const earlier = readdirSync(migrations)
        .filter((m) => /^\d/.test(m) && m < ALCOHOL_MIGRATION)
        .sort();
      for (const m of earlier) await db.executeMultiple(sql(m));

      const at = "2026-06-01T00:00:00.000+00:00";
      for (const id of ["with", "without"]) {
        await db.execute({
          sql: `INSERT INTO "Event" ("id", "code", "title", "createdBy", "updatedAt") VALUES (?, ?, ?, 'u1', ?)`,
          args: [id, id === "with" ? "100001" : "100002", `Тусовка ${id}`, at],
        });
        await db.execute({
          sql: `INSERT INTO "Block" ("id", "eventId", "type", "title", "config", "sortOrder", "updatedAt")
                VALUES (?, ?, 'food', 'Еда', '{}', 3, ?)`,
          args: [`food-${id}`, id, at],
        });
      }
      await db.execute({
        sql: `INSERT INTO "Block" ("id", "eventId", "type", "title", "config", "sortOrder", "updatedAt")
              VALUES ('my-alcohol', 'with', 'alcohol', 'Бар', '{"x":1}', 1, ?)`,
        args: [at],
      });

      await db.executeMultiple(sql(ALCOHOL_MIGRATION));

      const alcohol = async (eventId) =>
        (await db.execute({
          sql: `SELECT "id", "title", "config", "sortOrder" FROM "Block" WHERE "eventId" = ? AND "type" = 'alcohol'`,
          args: [eventId],
        })).rows.map((r) => [r.id, r.title, r.config, r.sortOrder]);
      // Свой блок остался как был, второго не появилось.
      assert.deepEqual(await alcohol("with"), [["my-alcohol", "Бар", '{"x":1}', 1]]);
      const [added] = await alcohol("without");
      assert.match(added[0], /^c[0-9a-f]{24}$/);
      assert.deepEqual(added.slice(1), ["Алкоголь", "{}", 4]);
    } finally {
      db.close();
    }
  });
});

describe("переводы в разделе «Деньги»", () => {
  test("отмечает отправитель, сумма и получатель проверяются", async () => {
    const event = await trio("Переводы");
    const [ownerId, annaId] = [await idOf(owner), await idOf(anna)];
    const url = `${event.url}/transfers`;
    for (const body of [
      { toUserId: ownerId, amount: 0 },
      { toUserId: ownerId, amount: -5 },
      { toUserId: ownerId, amount: "100" },
      { toUserId: ownerId, amount: 1e8 },
      { toUserId: annaId, amount: 100 },
      { toUserId: "nobody", amount: 100 },
      { amount: 100 },
    ]) {
      assert.equal((await anna.post(url, body)).status, 400, JSON.stringify(body));
    }
    const res = await anna.post(url, { toUserId: ownerId, amount: 100.005, fromUserId: ownerId });
    assert.equal(res.status, 201, res.text);
    assert.equal(res.json.fromUserId, annaId);
    assert.equal(res.json.amount, 100.01);
    const { transfers } = (await owner.get(event.url)).json;
    assert.deepEqual(
      transfers.map((t) => [t.fromUserId, t.toUserId, t.amount]),
      [[annaId, ownerId, 100.01]]
    );

    const stranger = await createEvent(boris, { title: "Чужая" });
    assert.equal((await anna.post(`${stranger.url}/transfers`, { toUserId: ownerId, amount: 1 })).status, 403);
  });

  test("отменить могут отправитель, получатель и организатор", async () => {
    const event = await trio("Отмена переводов");
    const [annaId, borisId] = [await idOf(anna), await idOf(boris)];
    const url = `${event.url}/transfers`;
    const send = async () => (await anna.post(url, { toUserId: borisId, amount: 50 })).json.id;

    const first = await send();
    const second = await send();
    const third = await send();
    assert.equal((await owner.del(`${url}?transferId=nope`)).status, 404);
    assert.equal((await anna.del(`${url}?transferId=${first}`)).status, 200);
    assert.equal((await boris.del(`${url}?transferId=${second}`)).status, 200);
    assert.equal((await owner.del(`${url}?transferId=${third}`)).status, 200);
    assert.deepEqual((await owner.get(event.url)).json.transfers, []);

    // Третий участник чужой перевод не трогает.
    const fromBoris = (await boris.post(url, { toUserId: await idOf(owner), amount: 10 })).json.id;
    assert.equal((await anna.del(`${url}?transferId=${fromBoris}`)).status, 403);
    // Участник с переводами не удаляется из тусовки.
    assert.equal((await owner.del(`${event.url}/participants?userId=${annaId}`)).status, 200);
    assert.equal((await owner.del(`${event.url}/participants?userId=${borisId}`)).status, 409);
  });
});

describe("авторы заметок и блюд", () => {
  test("заметку удаляют автор и организатор, правка автора не меняет", async () => {
    const event = await trio("Заметки");
    const block = event.blockId("afterparty");
    const items = `${event.url}/blocks/${block}/items`;
    const annaId = await idOf(anna);

    const res = await anna.post(items, { name: "Взять больше воды", data: { authorUserId: "someone" } });
    assert.equal(res.status, 201, res.text);
    assert.equal(JSON.parse(res.json.data).authorUserId, annaId);

    const patched = await boris.patch(items, { itemId: res.json.id, name: "Взять ещё больше воды", data: { authorUserId: "x" } });
    assert.equal(patched.status, 200, patched.text);
    assert.equal(JSON.parse(patched.json.data).authorUserId, annaId);

    assert.equal((await boris.del(`${items}?itemId=${res.json.id}`)).status, 403);
    assert.equal((await anna.del(`${items}?itemId=${res.json.id}`)).status, 200);
    const other = await addItem(boris, event, block, "Купить фонарик");
    assert.equal((await owner.del(`${items}?itemId=${other}`)).status, 200);
  });

  test("блюдо меню хранит предложившего, удалить может любой", async () => {
    const event = await trio("Меню");
    const block = event.blockId("menu");
    const items = `${event.url}/blocks/${block}/items`;
    const borisId = await idOf(boris);
    const dish = await addItem(boris, event, block, "Плов", { day: 1, meal: "dinner", suggestedByUserId: borisId });

    const patched = await anna.patch(items, { itemId: dish, data: { day: 1, meal: "dinner", suggestedByUserId: await idOf(anna) } });
    assert.equal(patched.status, 200, patched.text);
    assert.equal(JSON.parse(patched.json.data).suggestedByUserId, borisId);
    // В «Еде и покупках» права у всех одинаковые.
    assert.equal((await anna.del(`${items}?itemId=${dish}`)).status, 200);
    const other = await addItem(owner, event, block, "Суп", { day: 2, meal: "lunch" });
    assert.equal((await boris.del(`${items}?itemId=${other}`)).status, 200);
  });
});

describe("места по дням (раздел «Даты»)", () => {
  const trip = { start: "2027-05-01", end: "2027-05-05" };
  const at = (places, date) => placesOn(places, date, trip);

  test("старый конфиг — одно место на все дни; пустые места не хранятся", () => {
    assert.deepEqual(tripPlaces({ place: " Париж " }), [
      { place: "Париж", startDate: "", startTime: "", endDate: "", endTime: "" },
    ]);
    assert.deepEqual(tripPlaces({}), []);
    // Одно место без дат — как раньше, только `place`.
    assert.deepEqual(placesConfig([{ place: "Париж", startDate: "", startTime: "", endDate: "", endTime: "" }]), {
      place: "Париж",
    });
    const saved = placesConfig([
      { place: "", startDate: "2027-05-01", startTime: "", endDate: "", endTime: "" },
      { place: "Берлин", startDate: "2027-05-03", startTime: "18:00", endDate: "", endTime: "09:00" },
    ]);
    // Пустое название убрано, время без даты — тоже.
    assert.deepEqual(saved, {
      place: "Берлин",
      places: [{ place: "Берлин", startDate: "2027-05-03", startTime: "18:00", endDate: "", endTime: "" }],
    });
    assert.deepEqual(tripPlaces(saved), saved.places);
  });

  test("место с датами перекрывает место без дат, в день переезда — оба", () => {
    const places = tripPlaces({
      places: [
        { place: "Париж" },
        { place: "Берлин", startDate: "2027-05-03", startTime: "18:00", endDate: "2027-05-04", endTime: "10:00" },
        { place: "Прага", startDate: "2027-05-04", startTime: "15:00" },
      ],
    });
    const names = (date) => at(places, date).map((p) => [p.place, p.from, p.until].filter(Boolean).join(" "));
    assert.deepEqual(names("2027-05-01"), ["Париж"]);
    assert.deepEqual(names("2027-05-03"), ["Берлин 18:00"]);
    assert.deepEqual(names("2027-05-04"), ["Берлин 10:00", "Прага 15:00"]);
    // У Праги нет конца — до последнего дня поездки.
    assert.deepEqual(names("2027-05-05"), ["Прага"]);
    assert.deepEqual(at(tripPlaces({}), "2027-05-01"), []);
  });

  test("подряд идущие дни — отрезком", () => {
    const next = (d) => new Date(Date.parse(`${d}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
    assert.deepEqual(dateRuns(["2027-05-05", "2027-05-01", "2027-05-04", "2027-05-31", "2027-06-01"], next), [
      ["2027-05-01", "2027-05-01"],
      ["2027-05-04", "2027-05-05"],
      ["2027-05-31", "2027-06-01"],
    ]);
  });
});

describe("ночлег: типы, заселение и выселение", () => {
  const user = (id) => ({ id, nickname: id });
  const going = (id) => ({ attending: "yes", user: user(id), surveyResponses: [] });
  const lodging = (name, data, living = []) => ({
    id: name,
    name,
    data: JSON.stringify(data),
    claims: living.map((id) => ({ id: `${name}-${id}`, claimType: "book_spot", user: user(id) })),
  });
  const trip = (items) => ({
    participants: ["a", "b", "c"].map(going),
    blocks: [
      { id: "d", type: "date_place", config: JSON.stringify({ startDate: "2027-07-06", endDate: "2027-07-10" }), items: [] },
      { id: "t", type: "tent", config: "{}", items },
    ],
  });

  test("без типа — палатка; периоды — по дате заселения", () => {
    const view = buildLodging(
      trip([
        lodging("Шатёр", { totalSeats: 3 }),
        lodging("Ibis", { kind: "hotel", totalSeats: 2, checkInDate: "2027-07-08", checkOutDate: "2027-07-10" }),
        lodging("Студия", { kind: "apartment", totalSeats: 2, checkInDate: "2027-07-06", checkOutDate: "2027-07-08" }),
        lodging("Хостел", { kind: "spaceship", totalSeats: 1, checkInDate: "2027-07-06", checkOutDate: "2027-07-08" }),
      ])
    );
    assert.deepEqual(
      view.tents.map((x) => [x.name, x.kind, x.period]),
      [
        ["Шатёр", "tent", ""],
        ["Ibis", "hotel", "2027-07-08~2027-07-10"],
        ["Студия", "apartment", "2027-07-06~2027-07-08"],
        ["Хостел", "tent", "2027-07-06~2027-07-08"],
      ]
    );
    assert.deepEqual(view.periods, ["2027-07-06~2027-07-08", "2027-07-08~2027-07-10"]);
  });

  test("места по ночам: ночлег с датами — только с заселения до выселения", () => {
    const view = buildLodging(
      trip([
        lodging("Студия", { kind: "apartment", totalSeats: 3, checkInDate: "2027-07-06", checkOutDate: "2027-07-08" }, ["a"]),
        lodging("Ibis", { kind: "hotel", totalSeats: 2, checkInDate: "2027-07-08", checkInTime: "15:00" }, ["b"]),
      ])
    );
    assert.deepEqual(
      view.nights.map((n) => [n.date, n.people, n.spots]),
      [
        ["2027-07-06", 3, 3],
        ["2027-07-07", 3, 3],
        ["2027-07-08", 3, 2],
        ["2027-07-09", 3, 2],
      ]
    );
    assert.deepEqual(
      view.short.map((n) => n.date),
      ["2027-07-08", "2027-07-09"]
    );
    assert.deepEqual(view.withoutSpot, ["c"]);
  });
});
