// «Еда и покупки»: количество, «Пью / Не пью», порядок строк, напитки в API.
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { createClient } from "@libsql/client";
import { drinks, forgetDrink, renameDrink, setDrinks } from "../src/lib/alcohol.ts";
import { drinkList, purchases } from "../src/lib/food.ts";
import {
  formatAlcoholQuantity,
  formatPurchaseQuantity,
  parseNumber,
  parsePurchaseQuantity,
  purchaseQuantityData,
} from "../src/lib/quantity.ts";
import { addItem, createApp, createEvent, people } from "./helpers.mjs";

describe("количество", () => {
  test("старое количество текстом разбирается, где можно", () => {
    assert.deepEqual(parsePurchaseQuantity("2 кг"), { quantity: 2, unit: "kg" });
    assert.deepEqual(parsePurchaseQuantity("500г"), { quantity: 500, unit: "g" });
    assert.deepEqual(parsePurchaseQuantity("3 шт."), { quantity: 3, unit: "pcs" });
    assert.deepEqual(parsePurchaseQuantity("1,5 килограмма"), { quantity: 1.5, unit: "kg" });
    assert.deepEqual(parsePurchaseQuantity("6"), { quantity: 6 });
    assert.equal(parsePurchaseQuantity("2 батона"), null);
    assert.equal(parsePurchaseQuantity("пара пачек"), null);
    assert.equal(parsePurchaseQuantity("0 кг"), null);
  });

  test("из ИИ-списка и импорта — число и единица или текст как есть", () => {
    assert.deepEqual(purchaseQuantityData("4 кг"), { quantity: 4, unit: "kg" });
    assert.deepEqual(purchaseQuantityData("12"), { quantity: 12 });
    assert.deepEqual(purchaseQuantityData(" 2 батона "), { quantity: "2 батона" });
    assert.deepEqual(purchaseQuantityData(""), {});
    assert.deepEqual(purchaseQuantityData(undefined), {});
  });

  test("число вводится с запятой или точкой", () => {
    assert.equal(parseNumber("0,75"), 0.75);
    assert.equal(parseNumber(" 12.5 "), 12.5);
    for (const bad of ["", "0", "-1", "abc"]) assert.equal(parseNumber(bad), undefined);
  });

  test("покупки показываются с единицей", () => {
    assert.equal(formatPurchaseQuantity({ quantity: 6, unit: "kg" }, "ru"), "6 кг");
    assert.equal(formatPurchaseQuantity({ quantity: 0.5, unit: "kg" }, "ru"), "0,5 кг");
    assert.equal(formatPurchaseQuantity({ quantity: 3, unit: "pcs" }, "en"), "3 pcs");
    assert.equal(formatPurchaseQuantity({ quantity: 6 }, "ru"), "6");
    assert.equal(formatPurchaseQuantity({ quantity: "2 батона" }, "ru"), "2 батона");
    assert.equal(formatPurchaseQuantity({}, "ru"), "");
  });

  test("алкоголь: бутылки с объёмом или литры", () => {
    assert.equal(formatAlcoholQuantity({ quantity: 6, unit: "bottle", volumeL: 0.75 }, "ru"), "6 бутылок по 0,75 л");
    assert.equal(formatAlcoholQuantity({ quantity: 1, unit: "bottle" }, "ru"), "1 бутылка");
    assert.equal(formatAlcoholQuantity({ quantity: 3, unit: "bottle" }, "ru"), "3 бутылки");
    assert.equal(formatAlcoholQuantity({ quantity: 12, unit: "bottle" }, "ru"), "12 бутылок");
    assert.equal(formatAlcoholQuantity({ quantity: 21, unit: "bottle" }, "ru"), "21 бутылка");
    assert.equal(formatAlcoholQuantity({ quantity: 10, unit: "liter" }, "ru"), "10 л");
    assert.equal(formatAlcoholQuantity({ quantity: 6, unit: "bottle", volumeL: 0.75 }, "en"), "6 bottles × 0.75 l");
    assert.equal(formatAlcoholQuantity({ quantity: "ящик" }, "ru"), "ящик");
  });
});

describe("«Пью / Не пью»", () => {
  const names = ["Вино", "Пиво", "Виски"];

  test("читается так же, как в расчёте денег", () => {
    assert.equal(drinks(undefined, "Вино"), null);
    assert.equal(drinks({ preference: "all" }, "Вино"), true);
    assert.equal(drinks({ preference: "Всё" }, "Вино"), true);
    assert.equal(drinks({ preference: "none" }, "Вино"), false);
    assert.equal(drinks({ preference: "Не пью" }, "Вино"), false);
    assert.equal(drinks({ preference: "only", types: ["Пиво"] }, "Вино"), false);
    assert.equal(drinks({ preference: "Пью только...", types: ["Вино"] }, "Вино"), true);
  });

  test("отметка превращает ответ в «Пью только…»", () => {
    // «Всё», но один напиток не пью — остальные остаются.
    assert.deepEqual(setDrinks({ preference: "all" }, names, "Пиво", false), { preference: "only", types: ["Вино", "Виски"] });
    // «Не пью», но вот это пью.
    assert.deepEqual(setDrinks({ preference: "none" }, names, "Вино", true), { preference: "only", types: ["Вино"] });
    // Не отвечал: «Не пью» — пустой выбор, «Пью» — только этот напиток.
    assert.deepEqual(setDrinks(undefined, names, "Вино", false), { preference: "only", types: [] });
    assert.deepEqual(setDrinks(undefined, names, "Вино", true), { preference: "only", types: ["Вино"] });
    const only = { preference: "only", types: ["Пиво"], other: 1 };
    assert.deepEqual(setDrinks(only, names, "Вино", true), { preference: "only", types: ["Пиво", "Вино"], other: 1 });
    // Уже так — ответ не меняется.
    assert.equal(setDrinks(only, names, "Пиво", true), only);
  });

  test("переименование и удаление напитка правят выбор", () => {
    const answer = { preference: "only", types: ["Вино", "Пиво"] };
    assert.deepEqual(renameDrink(answer, "Вино", "Красное вино"), { preference: "only", types: ["Красное вино", "Пиво"] });
    assert.equal(renameDrink(answer, "Виски", "Ром"), null);
    assert.deepEqual(forgetDrink(answer, "Пиво"), { preference: "only", types: ["Вино"] });
    assert.equal(forgetDrink({ preference: "all" }, "Пиво"), null);
  });

  test("список напитков с моей отметкой", () => {
    const event = {
      startDate: null,
      endDate: null,
      participants: [
        { user: { id: "a", nickname: "Аня" }, surveyResponses: [{ blockId: "alc", response: '{"preference":"only","types":["Пиво"]}' }] },
        { user: { id: "b", nickname: "Боря" }, surveyResponses: [] },
      ],
      blocks: [
        {
          id: "alc",
          type: "alcohol",
          config: "{}",
          items: [
            { id: "1", name: "Вино", data: JSON.stringify({ quantity: 6, unit: "bottle", volumeL: 0.75, cost: 60, buyerUserId: "b" }) },
            { id: "2", name: "Пиво", data: JSON.stringify({ quantity: 10, unit: "liter", source: "Coop" }) },
          ],
        },
        {
          id: "food",
          type: "food",
          config: "{}",
          items: [{ id: "3", name: "Мясо", data: JSON.stringify({ quantity: 4, unit: "kg" }) }],
        },
      ],
    };
    const list = drinkList(event, "a", "ru");
    assert.deepEqual(
      list.map((d) => [d.name, d.quantity, d.cost, d.buyer, d.source, d.drinks]),
      [
        ["Вино", "6 бутылок по 0,75 л", 60, "Боря", "", false],
        ["Пиво", "10 л", 0, "", "Coop", true],
      ]
    );
    assert.deepEqual(drinkList(event, "b", "ru").map((d) => d.drinks), [null, null]);
    assert.deepEqual(purchases(event).map((p) => p.quantity), ["4 кг"]);
    assert.deepEqual(purchases(event, "en").map((p) => p.quantity), ["4 kg"]);
  });
});

const app = await createApp();
let owner, anna, boris;

describe("API", () => {
  before(async () => {
    await app.start();
    owner = await app.login(people.owner);
    anna = await app.login(people.anna);
    boris = await app.login(people.boris);
  });

  // Тусовка организатора, к которой присоединилась Аня.
  async function duo(title) {
    const event = await createEvent(owner, { title });
    assert.equal((await anna.post("/api/events/join", { code: event.code })).status, 201);
    const blocks = (await owner.get(event.url)).json.blocks;
    return { ...event, blockId: (type) => blocks.find((b) => b.type === type).id };
  }
  const names = async (event, blockId) =>
    (await owner.get(event.url)).json.blocks.find((b) => b.id === blockId).items.map((i) => i.name);

  test("порядок строк сохраняется и одинаков для всех", async () => {
    const event = await duo("Порядок");
    const food = event.blockId("food");
    const ids = [];
    for (const name of ["Хлеб", "Сыр", "Мясо"]) ids.push(await addItem(owner, event, food, name));
    // Новая строка — в конце.
    assert.deepEqual(await names(event, food), ["Хлеб", "Сыр", "Мясо"]);

    const order = `${event.url}/blocks/${food}/items/order`;
    const res = await anna.put(order, { itemIds: [ids[2], ids[0], ids[1]] });
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(await names(event, food), ["Мясо", "Хлеб", "Сыр"]);
    await addItem(anna, event, food, "Вода");
    assert.deepEqual(await names(event, food), ["Мясо", "Хлеб", "Сыр", "Вода"]);

    // Список должен совпадать со строками блока.
    assert.equal((await anna.put(order, { itemIds: [ids[0], ids[1]] })).status, 409);
    assert.equal((await anna.put(order, { itemIds: [ids[0], ids[0], ids[1]] })).status, 400);
    assert.equal((await anna.put(order, { itemIds: "x" })).status, 400);
    assert.equal((await anna.put(`${event.url}/blocks/nope/items/order`, { itemIds: [] })).status, 404);
    // Строки чужого блока не подходят.
    const menu = event.blockId("menu");
    assert.equal((await anna.put(`${event.url}/blocks/${menu}/items/order`, { itemIds: ids })).status, 409);
    // Не участник — нельзя.
    assert.equal((await boris.put(order, { itemIds: ids })).status, 403);
    assert.deepEqual(await names(event, food), ["Мясо", "Хлеб", "Сыр", "Вода"]);
  });

  test("в архиве порядок не меняется", async () => {
    const event = await duo("Архивный порядок");
    const food = event.blockId("food");
    const ids = [await addItem(owner, event, food, "А"), await addItem(owner, event, food, "Б")];
    const db = createClient({ url: `file:${app.dbPath}` });
    await db.execute({ sql: `UPDATE "Event" SET "archivedAt" = ? WHERE "id" = ?`, args: [new Date().toISOString(), event.id] });
    db.close();
    assert.equal((await anna.put(`${event.url}/blocks/${food}/items/order`, { itemIds: ids.reverse() })).status, 409);
  });

  test("напиток: поля сохраняются, одинаковое название — 409", async () => {
    const event = await duo("Напитки");
    // Блок «Алкоголь» есть у каждой тусовки сразу.
    const block = event.blockId("alcohol");
    const items = `${event.url}/blocks/${block}/items`;
    const data = { quantity: 6, unit: "bottle", volumeL: 0.75, source: "Coop", cost: 60, buyerUserId: (await anna.me()).userId };
    const wine = await anna.post(items, { name: "Вино", data });
    assert.equal(wine.status, 201, wine.text);
    assert.deepEqual(JSON.parse(wine.json.data), data);

    const twin = await owner.post(items, { name: " вино ", data: {} });
    assert.equal(twin.status, 409);
    assert.equal(twin.json.error, "Такой напиток уже есть");
    const beer = await addItem(owner, event, block, "Пиво", { quantity: 10, unit: "liter" });
    assert.equal((await owner.patch(items, { itemId: beer, name: "ВИНО" })).status, 409);
    // Своё же название с другим регистром — можно.
    assert.equal((await owner.patch(items, { itemId: beer, name: "пиво" })).status, 200);
  });

  test("переименование напитка сохраняет выбор, удаление — забывает", async () => {
    const event = await duo("Переименование");
    const block = event.blockId("alcohol");
    const items = `${event.url}/blocks/${block}/items`;
    const wine = await addItem(owner, event, block, "Вино");
    const beer = await addItem(owner, event, block, "Пиво");
    const answer = async (client) => {
      const me = (await client.me()).userId;
      const p = (await owner.get(event.url)).json.participants.find((x) => x.user.id === me);
      const r = p.surveyResponses.find((x) => x.blockId === block);
      return r && JSON.parse(r.response);
    };
    const saved = await anna.put(`${event.url}/responses`, {
      blockId: block,
      response: { preference: "only", types: ["Вино", "Пиво"] },
    });
    assert.equal(saved.status, 200, saved.text);
    await owner.put(`${event.url}/responses`, { blockId: block, response: { preference: "all" } });

    const renamed = await owner.patch(items, { itemId: wine, name: "Красное вино" });
    assert.equal(renamed.status, 200, renamed.text);
    assert.deepEqual(await answer(anna), { preference: "only", types: ["Красное вино", "Пиво"] });
    assert.deepEqual(await answer(owner), { preference: "all" });

    assert.equal((await anna.del(`${items}?itemId=${beer}`)).status, 200);
    assert.deepEqual(await answer(anna), { preference: "only", types: ["Красное вино"] });
    // Новый напиток с прежним названием никто не выбрал.
    await addItem(owner, event, block, "Пиво");
    assert.deepEqual(await answer(anna), { preference: "only", types: ["Красное вино"] });
  });

  test("старое количество текстом отдаётся как было", async () => {
    const event = await duo("Старые покупки");
    const food = event.blockId("food");
    await addItem(owner, event, food, "Хлеб", { quantity: "2 батона" });
    const item = (await anna.get(event.url)).json.blocks.find((b) => b.id === food).items[0];
    assert.deepEqual(JSON.parse(item.data), { quantity: "2 батона" });
  });
});
