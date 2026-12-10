import assert from "node:assert/strict";
import { before, test } from "node:test";
import { addBlock, addItem, createApp, createEvent, people, sleep, waitFor } from "./helpers.mjs";
import { createClient } from "@libsql/client";

const app = await createApp();
let owner, anna, boris, gosha, event;

before(async () => {
  await app.start();
  owner = await app.login(people.owner);
  anna = await app.login(people.anna);
  gosha = await app.login(people.gosha);
});

test("даты и место из окна создания попадают в раздел «Даты»", async () => {
  const created = await createEvent(owner, {
    title: "Сплав с датами",
    datePlace: { startDate: "2027-07-06", startTime: "", endDate: "2027-07-08", endTime: "18:00", place: "  Вуокса " },
  });
  const { blocks } = (await owner.get(created.url)).json;
  assert.deepEqual(JSON.parse(blocks.find((b) => b.type === "date_place").config), {
    startDate: "2027-07-06",
    endDate: "2027-07-08",
    endTime: "18:00",
    place: "Вуокса",
  });
  for (const [datePlace, error] of [
    [{ startDate: "2027-07-08", endDate: "2027-07-06" }, "Конец раньше начала"],
    [{ startDate: "6 июля" }, "Некорректные даты или место"],
    [{ place: 5 }, "Некорректные даты или место"],
    ["завтра", "Некорректные даты или место"],
  ]) {
    const res = await owner.post("/api/events", { title: "Неудачная", datePlace });
    assert.equal(res.status, 400, JSON.stringify(datePlace));
    assert.equal(res.json.error, error);
  }
});

test("создание тусовки с приглашениями", async () => {
  event = await createEvent(owner, {
    startDate: "2026-12-05",
    endDate: "2026-12-07",
    numDays: 3,
    invite: ["@anna_test", "Boris_Test"],
  });
  assert.match(event.code, /^\d{6}$/);
  assert.deepEqual(event.invites.map((i) => i.status), ["added", "invited"]);
});

test("бот пишет добавленному участнику", () =>
  waitFor("сообщение от бота", () =>
    app.telegram.messages.some((m) => String(m.chat_id) === "1002" && /добавили/.test(m.text))
  ));

test("приглашение по @username срабатывает при первом входе", async () => {
  boris = await app.login(people.boris);
  const events = (await boris.get("/api/events")).json;
  assert.ok(events.some((e) => e.id === event.id));
});

test("посторонний не видит тусовку в списке", async () => {
  assert.deepEqual((await gosha.get("/api/events")).json, []);
});

const closedRoutes = [
  ["GET", ""],
  ["PATCH", "", { title: "Взлом" }],
  ["DELETE", ""],
  ["GET", "/sync"],
  ["POST", "/blocks", { type: "food", title: "Взлом", config: {} }],
  ["POST", "/blocks/any/items", { name: "Взлом", data: {} }],
  ["PATCH", "/blocks/any/items", {}],
  ["DELETE", "/blocks/any/items"],
  ["PUT", "/responses", { attending: "yes" }],
  ["POST", "/visit"],
  ["POST", "/claims", { blockItemId: "any", claimType: "bring" }],
  ["DELETE", "/claims?claimId=any"],
  ["POST", "/participants", {}],
  ["POST", "/ai-shopping-list", {}],
  ["PUT", "/access", { open: true }],
];
for (const [method, path, body] of closedRoutes) {
  test(`закрыто для чужих: ${method} /api/events/[id]${path}`, async () => {
    assert.equal((await app.client().call(method, event.url + path, body)).status, 401);
    assert.equal((await gosha.call(method, event.url + path, body)).status, 403);
  });
}

test("пароль меняет только создатель", async () => {
  const set = await owner.put(`${event.url}/access`, { password: "secret12" });
  assert.equal(set.status, 200);
  assert.equal(set.json.hasPassword, true);
  assert.equal((await anna.put(`${event.url}/access`, { open: true })).status, 403);
});

test("присоединение по номеру и паролю", async () => {
  const join = (body) => gosha.post("/api/events/join", body);
  const asked = await join({ code: event.code });
  assert.equal(asked.status, 401);
  assert.equal(asked.json.passwordRequired, true);
  assert.equal((await join({ code: event.code, password: "bad12345" })).status, 403);
  assert.equal((await gosha.get(event.url)).status, 403);
  assert.equal((await join({ code: event.code, password: "secret12" })).status, 201);
  assert.equal((await gosha.get(event.url)).status, 200);
  assert.equal((await join({ code: event.code })).json.alreadyMember, true);
});

test("неверный и несуществующий номер", async () => {
  assert.equal((await gosha.post("/api/events/join", { code: "12" })).status, 400);
  const other = event.code === "000000" ? "111111" : "000000";
  assert.equal((await gosha.post("/api/events/join", { code: other })).status, 404);
});

test("перебор номеров блокируется", async () => {
  let last;
  for (let i = 0; i < 16; i++) last = await gosha.post("/api/events/join", { code: "12" });
  assert.equal(last.status, 429);
});

test("опросник сохраняется, устаревшая версия отклоняется", async () => {
  const blockId = await addBlock(owner, event, "date_place", {
    startDate: "2026-12-05",
    endDate: "2026-12-07",
  });
  const response = { startDate: "2026-12-05", endDate: "2026-12-07" };
  for (const client of [owner, anna, boris, gosha]) {
    assert.equal((await client.put(`${event.url}/responses`, { attending: "yes" })).status, 200);
    const saved = await client.put(`${event.url}/responses`, { blockId, response, expectedVersion: 0 });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.version, 1);
  }
  const stale = await anna.put(`${event.url}/responses`, { blockId, response, expectedVersion: 0 });
  assert.equal(stale.status, 409);
  const fresh = await anna.put(`${event.url}/responses`, { blockId, response, expectedVersion: 1 });
  assert.equal(fresh.status, 200);
});

test("опросник: первый заход и «Сохранить ответы»", async () => {
  const created = await createEvent(owner, { title: "Первый заход" });
  assert.equal((await anna.post("/api/events/join", { code: created.code })).status, 201);
  const visit = () => anna.post(`${created.url}/visit`);
  const lastActivity = async () => (await owner.get(created.url)).json.lastActivity;
  const before = await lastActivity();
  await sleep(5);
  assert.deepEqual((await visit()).json, { firstVisit: true, surveyDone: false });
  // Второй заход — уже не первый; сам заход «последнюю активность» не сдвигает.
  assert.deepEqual((await visit()).json, { firstVisit: false, surveyDone: false });
  assert.equal(await lastActivity(), before);

  for (const body of [{ surveyDone: false }, { surveyDone: "yes" }, { attending: "maybe" }]) {
    const res = await anna.put(`${created.url}/responses`, body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  assert.equal((await anna.put(`${created.url}/responses`, { surveyDone: true })).status, 200);
  assert.deepEqual((await visit()).json, { firstVisit: false, surveyDone: true });
  const { participants } = (await owner.get(created.url)).json;
  const me = participants.find((p) => p.user.nickname === "Аня");
  assert.ok(me.surveyDoneAt);
  // Ответ без «Сохранить ответы» (например, «Еду» в «Обзоре») опросник не закрывает.
  assert.equal((await owner.put(`${created.url}/responses`, { attending: "yes" })).status, 200);
  assert.deepEqual((await owner.post(`${created.url}/visit`)).json, { firstVisit: true, surveyDone: false });
  assert.equal((await owner.del(created.url)).status, 200);
});

test("снаряжение: чужую заявку снимает только её автор или создатель", async () => {
  const blockId = await addBlock(owner, event, "equipment");
  const itemId = await addItem(anna, event, blockId, "Котёл", { itemMode: "bring" });
  const claim = () => anna.post(`${event.url}/claims`, { blockItemId: itemId, claimType: "bring" });
  const first = await claim();
  assert.equal(first.status, 200);
  const url = (id) => `${event.url}/claims?claimId=${id}`;
  assert.equal((await boris.del(url(first.json.id))).status, 403);
  assert.equal((await anna.del(url(first.json.id))).status, 200);
  const second = await claim();
  assert.equal((await owner.del(url(second.json.id))).status, 200);
});

test("удаление отметки, позиции и блока меняет время последнего изменения", async () => {
  const blockId = await addBlock(owner, event, "equipment");
  const itemId = await addItem(owner, event, blockId, "Пила", { itemMode: "bring" });
  const claim = await anna.post(`${event.url}/claims`, { blockItemId: itemId, claimType: "bring" });
  assert.equal(claim.status, 200);
  // Удаляем не самое новое: время последнего изменения остаётся за другой записью.
  await addItem(owner, event, await addBlock(owner, event, "food"), "Гречка");

  const items = `${event.url}/blocks/${blockId}/items`;
  for (const [user, url] of [
    [anna, `${event.url}/claims?claimId=${claim.json.id}`],
    [owner, `${items}?itemId=${itemId}`],
    [owner, items],
  ]) {
    const before = (await owner.get(`${event.url}/sync`)).json.updatedAt;
    await sleep(5);
    assert.equal((await user.del(url)).status, 200);
    const { updatedAt } = (await owner.get(`${event.url}/sync`)).json;
    assert.ok(updatedAt > before, url);
    assert.equal((await owner.get(event.url)).json.lastActivity, updatedAt);
  }
});

test("участник не может удалить тусовку", async () => {
  assert.equal((await anna.del(event.url)).status, 403);
  assert.equal((await owner.get(event.url)).status, 200);
});

test("ответ API не содержит пароля и Telegram ID", async () => {
  const { text } = await anna.get(event.url);
  assert.doesNotMatch(text, /passwordHash|telegramId/);
});

test("некорректные данные дают 400, а не падение", async () => {
  const blockId = await addBlock(owner, event, "food");
  const cases = [
    ["POST", "/api/events", { title: 123 }],
    ["POST", "/api/events", { title: "abc", description: 5 }],
    ["POST", `${event.url}/blocks/${blockId}/items`, {}],
    ["PUT", `${event.url}/responses`, { attending: { a: 1 } }],
  ];
  for (const [method, path, body] of cases) {
    const res = await owner.call(method, path, body);
    assert.equal(res.status, 400, `${method} ${JSON.stringify(body)}: ${res.status}`);
  }
});

test("создатель удаляет тусовку", async () => {
  assert.equal((await owner.del(event.url)).status, 200);
  assert.notEqual((await owner.get(event.url)).status, 200);
  assert.deepEqual((await anna.get("/api/events")).json, []);
});

test("валюта: по умолчанию BYN, есть EUR, выбирается при создании, менять может только организатор", async () => {
  const plain = await createEvent(owner, { title: "Без валюты" });
  assert.equal((await owner.get(plain.url)).json.currency, "BYN");
  assert.equal((await owner.post("/api/events", { title: "Рубли", currency: "RUB" })).status, 400);
  const eur = await createEvent(owner, { title: "Евро", currency: "EUR" });
  assert.equal((await owner.get(eur.url)).json.currency, "EUR");
  const usd = await createEvent(owner, { title: "В долларах", currency: "USD" });
  assert.equal((await owner.get(usd.url)).json.currency, "USD");

  assert.equal((await anna.post("/api/events/join", { code: usd.code })).status, 201);
  const set = (client, currency) => client.patch(usd.url, { currency });
  assert.equal((await set(anna, "CHF")).status, 403);
  assert.equal((await set(owner, "RUB")).status, 400);
  assert.equal((await set(owner, "CHF")).status, 200);
  assert.equal((await anna.get(usd.url)).json.currency, "CHF");

  const db = createClient({ url: `file:${app.dbPath}` });
  await db.execute({ sql: `UPDATE "Event" SET "archivedAt" = ? WHERE "id" = ?`, args: [new Date().toISOString(), usd.id] });
  db.close();
  assert.equal((await set(owner, "BYN")).status, 409);
  assert.equal((await owner.get(usd.url)).json.currency, "CHF");
});
