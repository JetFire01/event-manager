import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import http from "node:http";
import { join } from "node:path";
import { before, after, describe, test } from "node:test";
import { createClient } from "@libsql/client";
import { createBrowser } from "./browser.mjs";
import { addBlock, addItem, createApp, createEvent, people } from "./helpers.mjs";

// Поддельный Gemini: запоминает промпты, отвечает готовым списком.
const prompts = [];
const gemini = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const prompt = JSON.parse(Buffer.concat(chunks)).contents[0].parts[0].text;
    prompts.push(prompt);
    // «Список покупок на один день» спрашивает продукты на человека для блюд не из справочника.
    // «Загадочное» блюдо ИИ «не знает».
    const answer = prompt.includes("на ОДНОГО человека")
      ? {
          dishes: [...prompt.matchAll(/^- (.+)$/gm)]
            .map((m) => m[1])
            .filter((name) => !name.includes("Загадочн"))
            .map((name) => ({ name, ingredients: [{ product: "рис", quantity: 50, unit: "г" }, { product: "Яйцо", quantity: 1, unit: "шт" }] })),
        }
      : { items: [{ name: "Рис", quantity: "1 кг" }], rationale: "по нормам" };
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }));
  });
});
await new Promise((r) => gemini.listen(0, "127.0.0.1", r));
after(() => gemini.close());

const app = await createApp();
const withScreen = await createBrowser(app);
let owner, anna;

before(async () => {
  await app.start({
    GEMINI_API_KEY: "test",
    GEMINI_API_BASE: `http://127.0.0.1:${gemini.address().port}`,
  });
  owner = await app.login(people.owner);
  anna = await app.login(people.anna);
});

const names = async () => (await owner.get("/api/dishes")).json.map((d) => d.name);

describe("справочник блюд", () => {
  let plov;

  test("без входа закрыт", async () => {
    const guest = app.client();
    for (const [method, path, body] of [
      ["GET", "/api/dishes"],
      ["POST", "/api/dishes", { name: "Плов", ingredients: [] }],
      ["PATCH", "/api/dishes/any", { name: "Плов" }],
      ["DELETE", "/api/dishes/any"],
    ]) {
      assert.equal((await guest.call(method, path, body)).status, 401, `${method} ${path}`);
    }
  });

  test("создание: пробелы по краям и пустые строки продуктов отбрасываются", async () => {
    const res = await owner.post("/api/dishes", {
      name: "  Плов ",
      ingredients: [
        { product: " Рис ", quantity: 100, unit: "г" },
        { product: "", quantity: "1", unit: "г" },
        { product: "   " },
        "мусор",
        { product: "Масло", quantity: "15", unit: "мл" },
      ],
    });
    assert.equal(res.status, 201, res.text);
    plov = res.json;
    assert.equal(plov.name, "Плов");
    assert.deepEqual(JSON.parse(plov.ingredients), [
      { product: "Рис", quantity: "100", unit: "г" },
      { product: "Масло", quantity: "15", unit: "мл" },
    ]);
  });

  test("блюдо без продуктов можно, без названия или со странными продуктами — нет", async () => {
    assert.equal((await owner.post("/api/dishes", { name: "Чай" })).status, 201);
    assert.equal((await owner.post("/api/dishes", { name: " Ч ", ingredients: [] })).status, 400);
    assert.equal((await owner.post("/api/dishes", { name: "Суп", ingredients: "рис" })).status, 400);
  });

  test("дубль названия без учёта регистра и пробелов — 409, в том числе у другого человека", async () => {
    for (const [client, name] of [[owner, "плов"], [anna, "  ПЛОВ  "], [anna, "чай"]]) {
      const res = await client.post("/api/dishes", { name, ingredients: [] });
      assert.equal(res.status, 409, name);
      assert.match(res.json.error, /уже есть/);
    }
  });

  test("список по алфавиту, кириллица без учёта регистра", async () => {
    assert.equal((await anna.post("/api/dishes", { name: "аджика" })).status, 201);
    assert.equal((await anna.post("/api/dishes", { name: "Борщ" })).status, 201);
    assert.deepEqual(await names(), ["аджика", "Борщ", "Плов", "Чай"]);
  });

  test("правка: продукты, переименование, дубль при переименовании", async () => {
    const url = `/api/dishes/${plov.id}`;
    let res = await anna.patch(url, {
      name: "ПЛОВ",
      ingredients: [{ product: "Рис", quantity: "120", unit: "г" }, { product: "" }],
    });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.json.name, "ПЛОВ");
    assert.deepEqual(JSON.parse(res.json.ingredients), [{ product: "Рис", quantity: "120", unit: "г" }]);

    res = await owner.patch(url, { name: " борщ " });
    assert.equal(res.status, 409);
    assert.equal((await owner.patch(url, { name: "П" })).status, 400);
    assert.equal((await owner.patch(url, { ingredients: {} })).status, 400);
    assert.equal((await owner.patch("/api/dishes/nope", { name: "Каша" })).status, 404);

    res = await owner.patch(url, { name: "Плов узбекский" });
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(res.json.ingredients), [{ product: "Рис", quantity: "120", unit: "г" }]);
  });

  test("удаление", async () => {
    assert.equal((await owner.del(`/api/dishes/${plov.id}`)).status, 200);
    assert.ok(!(await names()).includes("Плов узбекский"));
    assert.equal((await owner.del(`/api/dishes/${plov.id}`)).status, 404);
  });
});

describe("шаблоны событий без норм", () => {
  test("нормы в шаблоне больше не хранятся и не попадают в новую тусовку", async () => {
    const created = await owner.post("/api/event-templates", {
      name: "Шашлыки",
      foodNorms: [{ name: "Шашлык", items: [{ product: "Мясо", quantity: "300", unit: "г" }] }],
      equipmentItems: [{ name: "Мангал", quantity: "1 шт", itemMode: "bring" }],
    });
    assert.equal(created.status, 201, created.text);
    assert.ok(!("foodNorms" in created.json));
    const patched = await owner.patch(`/api/event-templates/${created.json.id}`, {
      foodNorms: [{ name: "Плов", items: [] }],
    });
    assert.equal(patched.status, 200);
    assert.ok(!("foodNorms" in patched.json));

    const event = await createEvent(owner, { eventTypeId: created.json.id });
    const { blocks } = (await owner.get(event.url)).json;
    const food = blocks.find((b) => b.type === "food");
    assert.deepEqual(JSON.parse(food.config), {});
    const equipment = blocks.find((b) => b.type === "equipment");
    assert.deepEqual(equipment.items.map((it) => it.name), ["Мангал"]);
  });
});

describe("список покупок по меню", () => {
  async function menuEvent(title, dishes) {
    const event = await createEvent(owner, { title });
    const menu = await addBlock(owner, event, "menu");
    for (const dish of dishes) await addItem(owner, event, menu, dish, { dayIndex: 0, meal: "обед" });
    return event;
  }

  test("нормы берутся из справочника блюд, только для блюд из меню", async () => {
    for (const dish of [
      { name: "Гречка с тушёнкой", ingredients: [{ product: "Гречка", quantity: "90", unit: "г" }] },
      { name: "Солянка", ingredients: [{ product: "Колбаса", quantity: "70", unit: "г" }] },
    ]) {
      assert.equal((await anna.post("/api/dishes", dish)).status, 201);
    }
    const event = await menuEvent("Поход с гречкой", ["  гречка С ТУШЁНКОЙ ", "Шарлотка"]);
    const res = await owner.post(`${event.url}/ai-shopping-list`, {});
    assert.equal(res.status, 200, res.text);
    assert.equal(res.json.meta.foodNormsAvailable, true);
    assert.deepEqual(res.json.items, [{ name: "Рис", quantity: "1 кг" }]);

    const prompt = prompts.at(-1);
    assert.match(prompt, /НОРМЫ РАСХОДА ИЗ СПРАВОЧНИКА БЛЮД/);
    assert.match(prompt, /Блюдо: "Гречка с тушёнкой"/);
    assert.match(prompt, /Гречка: 90 г/);
    assert.doesNotMatch(prompt, /Солянка|Колбаса/);
  });

  test("если совпадений нет, ИИ придумывает сам", async () => {
    const event = await menuEvent("Поход с шарлоткой", ["Шарлотка"]);
    const res = await owner.post(`${event.url}/ai-shopping-list`, {});
    assert.equal(res.status, 200, res.text);
    assert.equal(res.json.meta.foodNormsAvailable, false);
    assert.match(prompts.at(-1), /в справочнике блюд нет ни одного блюда из меню/);
    assert.doesNotMatch(prompts.at(-1), /Гречка: 90 г/);
  });
});

describe("список покупок на один день", () => {
  let event;
  const day = async (client, date) => {
    const res = await client.get(`${event.url}/day-shopping?date=${date}`);
    assert.equal(res.status, 200, res.text);
    return res.json;
  };

  before(async () => {
    event = await createEvent(owner, {
      title: "День за днём",
      datePlace: { startDate: "2027-07-06", startTime: "", endDate: "2027-07-08", endTime: "", place: "" },
    });
    assert.equal((await anna.post("/api/events/join", { code: event.code })).status, 201);
    // Аня приезжает только 7 июля.
    const dates = await addBlock(owner, event, "date_place");
    const saved = await anna.put(`${event.url}/responses`, {
      blockId: dates,
      response: { startDate: "2027-07-07", endDate: "2027-07-08" },
      expectedVersion: 0,
    });
    assert.equal(saved.status, 200, saved.text);

    for (const [name, ingredients] of [
      ["Гуляш дневной", [{ product: "Говядина", quantity: "200", unit: "г" }, { product: "Рис", quantity: "100", unit: "г" }, { product: "Соль", quantity: "по вкусу", unit: "" }]],
      ["Омлет дневной", [{ product: "яйцо", quantity: "2", unit: "шт" }, { product: "Молоко", quantity: "300", unit: "мл" }]],
    ]) {
      assert.equal((await owner.post("/api/dishes", { name, ingredients })).status, 201);
    }
    const menu = await addBlock(owner, event, "menu");
    await addItem(owner, event, menu, "гуляш дневной", { dayIndex: 0, meal: "dinner" });
    await addItem(owner, event, menu, "Омлет дневной", { dayIndex: 1, meal: "breakfast" });
    await addItem(owner, event, menu, "Гуляш дневной", { dayIndex: 1, meal: "dinner" });
    await addItem(owner, event, menu, "Уха дневная", { dayIndex: 1, meal: "lunch" });
    await addItem(owner, event, menu, "Загадочное блюдо", { dayIndex: 2, meal: "lunch" });
  });

  test("только участникам; дата обязательна", async () => {
    assert.equal((await app.client().get(`${event.url}/day-shopping?date=2027-07-06`)).status, 401);
    const boris = await app.login(people.boris);
    assert.equal((await boris.get(`${event.url}/day-shopping?date=2027-07-06`)).status, 403);
    assert.equal((await owner.get(`${event.url}/day-shopping?date=6 июля`)).status, 400);
  });

  test("продукты блюд дня × кто на месте; нечисловое количество — как есть", async () => {
    const first = await day(owner, "2027-07-06");
    assert.equal(first.people, 1); // Аня ещё не приехала
    assert.deepEqual(first.dishes, ["гуляш дневной"]);
    assert.deepEqual(
      first.items.map((r) => [r.product, r.amount, r.text, r.unit]),
      [["Говядина", 200, "", "г"], ["Рис", 100, "", "г"], ["Соль", null, "по вкусу", ""]]
    );
    assert.deepEqual([first.ai, first.missing], [[], []]);
  });

  test("одинаковые продукты складываются; блюда не из справочника — от ИИ, один раз", async () => {
    const asked = prompts.length;
    const second = await day(owner, "2027-07-07");
    assert.equal(second.people, 2);
    assert.deepEqual(second.dishes, ["Омлет дневной", "Уха дневная", "Гуляш дневной"]);
    const row = (product) => second.items.find((r) => r.product.toLowerCase() === product.toLowerCase());
    // Яйца: омлет 2 шт + уха 1 шт (от ИИ, «Яйцо» и «яйцо» — один продукт) на двоих.
    assert.deepEqual([row("яйцо").amount, row("яйцо").unit, row("яйцо").dishes], [6, "шт", ["Омлет дневной", "Уха дневная"]]);
    assert.equal(row("Молоко").amount, 600);
    assert.equal(row("Говядина").amount, 400);
    assert.equal(row("Рис").amount, 300); // гуляш 100 г + уха 50 г, на двоих
    assert.deepEqual(second.ai, ["Уха дневная"]);
    assert.equal(prompts.length, asked + 1);
    assert.ok(prompts.at(-1).includes("- Уха дневная"));
    assert.ok(!prompts.at(-1).includes("Гуляш"));

    await day(anna, "2027-07-07");
    assert.equal(prompts.length, asked + 1, "второй раз ИИ не спрашиваем");
  });

  test("ИИ блюдо не знает — оно в «не удалось посчитать»; дня без блюд — пусто", async () => {
    const third = await day(owner, "2027-07-08");
    assert.deepEqual([third.items, third.ai, third.missing], [[], [], ["Загадочное блюдо"]]);
    const outside = await day(owner, "2027-07-09");
    assert.deepEqual([outside.dishes, outside.items, outside.people], [[], [], 0]);
  });
});

describe("миграция норм в справочник блюд", () => {
  const migrations = new URL("../prisma/migrations/", import.meta.url).pathname;
  const DISHES = "20261203000000_dishes";
  const sql = (name) => readFileSync(join(migrations, name, "migration.sql"), "utf8");

  test("подблоки норм всех шаблонов становятся блюдами, колонка удаляется", async () => {
    const dir = mkdtempSync(join(process.env.TUSOVKA_TEST_DIR, "migration-"));
    const db = createClient({ url: `file:${join(dir, "old.db")}` });
    try {
      const earlier = readdirSync(migrations).filter((m) => /^\d/.test(m) && m < DISHES).sort();
      for (const m of earlier) await db.executeMultiple(sql(m));

      const norms = (list) => JSON.stringify(list);
      const template = (id, createdAt, createdBy, foodNorms) =>
        db.execute({
          sql: `INSERT INTO "EventTemplate" ("id", "name", "foodNorms", "createdBy", "createdAt", "updatedAt")
                VALUES (?, ?, ?, ?, ?, ?)`,
          args: [id, `Шаблон ${id}`, foodNorms, createdBy, createdAt, createdAt],
        });
      // Вставлен раньше, но создан позже — его «Шашлык» не должен победить.
      await template("late", "2026-06-02T00:00:00.000+00:00", "u-late", norms([
        { name: "Шашлык", items: [{ product: "Свинина", quantity: "999", unit: "г" }] },
        { name: "  Плов ", items: [{ product: " Рис ", quantity: "100", unit: "г" }, { product: "", quantity: "1" }] },
      ]));
      await template("early", "2026-06-01T00:00:00.000+00:00", "u-early", norms([
        { name: "Шашлык", items: [{ product: "Мясо", quantity: "300", unit: "г" }, { product: "Лук", quantity: 50 }] },
        { name: "", items: [{ product: "Без блюда", quantity: "1", unit: "г" }] },
        { name: "Чай", items: [] },
        { name: "Soup" },
      ]));
      await template("broken", "2026-06-03T00:00:00.000+00:00", "u3", "not json");
      await template("object", "2026-06-04T00:00:00.000+00:00", "u3", norms({ name: "Каша" }));
      await template("latin", "2026-06-05T00:00:00.000+00:00", "u5", norms([{ name: "SOUP", items: [] }]));
      await db.execute(`INSERT INTO "Event" ("id", "title", "eventTypeId", "createdBy", "updatedAt")
                        VALUES ('ev', 'Тусовка', 'early', 'u-early', '2026-06-06T00:00:00.000+00:00')`);

      await db.executeMultiple(sql(DISHES));

      const dishes = (await db.execute(
        `SELECT "name", "ingredients", "createdBy", "createdAt" FROM "Dish" ORDER BY "name"`
      )).rows.map((r) => ({
        name: r.name,
        ingredients: JSON.parse(r.ingredients),
        createdBy: r.createdBy,
        createdAt: r.createdAt,
      }));
      assert.deepEqual(dishes, [
        { name: "Soup", ingredients: [], createdBy: "u-early", createdAt: "2026-06-01T00:00:00.000+00:00" },
        {
          name: "Плов",
          ingredients: [{ product: "Рис", quantity: "100", unit: "г" }],
          createdBy: "u-late",
          createdAt: "2026-06-02T00:00:00.000+00:00",
        },
        { name: "Чай", ingredients: [], createdBy: "u-early", createdAt: "2026-06-01T00:00:00.000+00:00" },
        {
          name: "Шашлык",
          ingredients: [
            { product: "Мясо", quantity: "300", unit: "г" },
            { product: "Лук", quantity: "50", unit: "" },
          ],
          createdBy: "u-early",
          createdAt: "2026-06-01T00:00:00.000+00:00",
        },
      ]);
      const ids = (await db.execute(`SELECT "id" FROM "Dish"`)).rows.map((r) => r.id);
      assert.equal(new Set(ids).size, ids.length);

      const columns = (await db.execute(`PRAGMA table_info("EventTemplate")`)).rows.map((r) => r.name);
      assert.ok(!columns.includes("foodNorms"));
      assert.equal((await db.execute(`SELECT count(*) AS n FROM "EventTemplate"`)).rows[0].n, 5);
      const event = (await db.execute(`SELECT "eventTypeId" FROM "Event" WHERE "id" = 'ev'`)).rows[0];
      assert.equal(event.eventTypeId, "early");
    } finally {
      db.close();
    }
  });
});

test("окно ИИ-списка: удалив все строки, ИИ заново не спрашиваем", async () => {
  // Раньше пустой список в окне сразу запускал новый запрос к ИИ и подставлял его ответ.
  const event = await createEvent(owner, { title: "Удаляем строки" });
  const menu = (await owner.get(event.url)).json.blocks.find((b) => b.type === "menu");
  await addItem(owner, event, menu.id, "Плов", { dayIndex: 0, meal: "обед" });
  const before = prompts.length;
  // Первый заход открыл бы опросник — он уже позади.
  assert.equal((await owner.post(`${event.url}/visit`)).status, 200);
  await withScreen({ client: owner }, async (s) => {
    await s.open(`/event/${event.id}/food`);
    await s.press("Сгенерировать список");
    await s.page.waitForSelector('button[title="×"]');
    await s.page.click('button[title="×"]');
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(await s.page.$('button[title="×"]'), null);
  });
  assert.equal(prompts.length - before, 1);
});
