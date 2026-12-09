// Архив и напоминания о долгах: расчёты (src/lib/lifecycle.ts) напрямую и фоновая задача
// на настоящем сервере (src/lib/lifecycle-jobs.ts).
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import {
  addDays,
  archiveDue,
  daysUntil,
  packReminderDue,
  surveyReminderDue,
  surveyReminderText,
  withinHours,
  eventEnd,
  eventPlace,
  eventStart,
  localDay,
  reminderDue,
  reminderText,
} from "../src/lib/lifecycle.ts";
import { createBrowser } from "./browser.mjs";
import { addBlock, addItem, createApp, createEvent, people, say, sleep, waitFor } from "./helpers.mjs";

const dated = (config, event = {}) => ({ ...event, blocks: [{ type: "date_place", config: JSON.stringify(config) }] });

describe("даты тусовки", () => {
  test("берутся из раздела «Даты», иначе из самой тусовки", () => {
    assert.equal(eventEnd(dated({ startDate: "2026-07-10", endDate: "2026-07-12" })), "2026-07-12");
    assert.equal(eventEnd(dated({ startDate: "2026-07-10" })), "2026-07-10");
    assert.equal(eventEnd(dated({}, { startDate: "2026-05-01", endDate: "2026-05-03" })), "2026-05-03");
    assert.equal(eventEnd(dated({ endDate: "не дата" })), "");
    assert.equal(eventEnd({ blocks: [] }), "");
    assert.equal(eventStart(dated({ startDate: "2026-07-10", endDate: "2026-07-12" })), "2026-07-10");
    assert.equal(eventStart(dated({ endDate: "2026-07-12" })), "2026-07-12");
    assert.equal(eventPlace(dated({ place: "  Селигер " })), "Селигер");
    assert.equal(eventPlace(dated({ place: 5 })), "");
  });

  test("архив — через 30 дней после окончания, напоминание — с первого дня по седьмой", () => {
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(archiveDue("2026-07-12", "2026-08-10"), false);
    assert.equal(archiveDue("2026-07-12", "2026-08-11"), true);
    assert.equal(reminderDue("2026-07-12", "2026-07-12"), false);
    assert.equal(reminderDue("2026-07-12", "2026-07-13"), true);
    assert.equal(reminderDue("2026-07-12", "2026-07-19"), true);
    assert.equal(reminderDue("2026-07-12", "2026-07-20"), false);
    assert.equal(localDay(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
  });

  test("в напоминании — только свои долги и ссылка на «Деньги»", () => {
    const names = new Map([
      ["a", "Аня"],
      ["o", "Организатор"],
      ["b", "Борис"],
    ]);
    const pending = [
      { fromUserId: "a", toUserId: "o", amount: 1500 },
      { fromUserId: "a", toUserId: "b", amount: 99.5 },
      { fromUserId: "b", toUserId: "o", amount: 10 },
    ];
    const text = reminderText("a", pending, names, { id: "ev1", title: "Сплав" }, "https://t.example/");
    assert.match(text, /«Сплав» закончилась/);
    assert.match(text, /• Организатор — 1500\u00a0BYN\n/);
    assert.match(text, /• Борис — 99[,.]5\u00a0BYN/);
    assert.doesNotMatch(text, /— 10\b/);
    assert.ok(text.endsWith("\nhttps://t.example/event/ev1/money"), text);
    assert.equal(reminderText("o", pending, names, { id: "ev1", title: "Сплав" }), null);
    const chf = reminderText("a", pending, names, { id: "ev1", title: "Сплав", currency: "CHF" });
    assert.match(chf, /• Организатор — 1500\u00a0CHF\n/);
  });
});

describe("напоминания перед тусовкой", () => {
  test("опросник — за 3 дня и меньше, сборы — накануне, только днём", () => {
    assert.equal(daysUntil("2027-07-06", "2027-07-03"), 3);
    assert.deepEqual(
      ["2027-07-02", "2027-07-03", "2027-07-05", "2027-07-06"].map((d) => surveyReminderDue("2027-07-06", d)),
      [false, true, true, false]
    );
    assert.deepEqual(
      ["2027-07-04", "2027-07-05", "2027-07-06"].map((d) => packReminderDue("2027-07-06", d)),
      [false, true, false]
    );
    const at = (h) => new Date(2027, 6, 1, h, 30);
    assert.deepEqual([9, 10, 21, 22].map((h) => withinHours(at(h))), [false, true, true, false]);
    assert.equal(withinHours(at(3), "0-24"), true);
  });

  test("текст про опросник", () => {
    const event = { id: "ev1", title: "Сплав" };
    assert.equal(
      surveyReminderText(event, 3, "https://t.example/"),
      "До тусовки «Сплав» осталось 3 дня, а опросник ещё не заполнен. Ответь на него — так все узнают, " +
        "когда ты едешь и что берёшь.\nhttps://t.example/event/ev1/survey"
    );
    assert.match(surveyReminderText(event, 1), /^Тусовка «Сплав» уже завтра, а опросник/);
  });
});

// Фоновая задача на сервере: проверка раз в секунду.
const app = await createApp();
const withScreen = await createBrowser(app);
let owner, anna, boris;
const today = localDay(new Date());
const ago = (n) => addDays(today, -n);

before(async () => {
  await app.start({ LIFECYCLE_FIRST_CHECK_MS: "500", LIFECYCLE_CHECK_MS: "1000" });
  owner = await app.login(people.owner);
  anna = await app.login(people.anna);
  boris = await app.login(people.boris);
});

const setDates = (event, startDate, endDate) =>
  addBlock(owner, event, "date_place", { startDate, endDate, place: "Селигер" });

async function trip(title, startDate, endDate, ...others) {
  const event = await createEvent(owner, { title });
  for (const c of others) assert.equal((await c.post("/api/events/join", { code: event.code })).status, 201);
  if (startDate) await setDates(event, startDate, endDate);
  return event;
}
const getEvent = async (client, event) => (await client.get(event.url)).json;
const about = (title, chat) =>
  app.telegram.messages.filter((m) => String(m.chat_id) === String(chat) && String(m.text).includes(`«${title}»`));
const chatLinked = async (event) => (await owner.get(`${event.url}/telegram`)).json.chatLinked;
// Подключает тусовку к групповому чату от имени Ани.
async function linkChat(event, chatId) {
  say(app, people.anna, `/link ${event.code}`, { id: chatId, type: "group", title: "Друзья" });
  await waitFor("чат подключён", () => chatLinked(event));
}
const idOf = async (client) => (await client.me()).userId;

describe("архив", () => {
  test("через месяц после окончания тусовка уходит в архив: только чтение, переводы можно", async () => {
    const old = await trip("Прошлогодний сплав", ago(40), ago(35), anna);
    const fresh = await trip("Недавний сплав", ago(10), ago(5), anna);
    const undated = await trip("Без дат", "", "", anna);
    const archived = await waitFor("архив", async () => (await getEvent(anna, old)).archivedAt);
    assert.ok(archived);
    await sleep(1500); // ещё одна проверка: свежую и без дат не трогает
    assert.equal((await getEvent(anna, fresh)).archivedAt, null);
    assert.equal((await getEvent(anna, undated)).archivedAt, null);

    // В списке тусовок видно, какие в архиве.
    const list = (await anna.get("/api/events")).json;
    assert.ok(list.find((e) => e.id === old.id).archivedAt);
    assert.equal(list.find((e) => e.id === fresh.id).archivedAt, null);

    const { blocks } = await getEvent(owner, old);
    const blockId = blocks.find((b) => b.type === "equipment").id;
    const [ownerId, annaId] = [await idOf(owner), await idOf(anna)];
    for (const [client, method, path, body] of [
      [anna, "patch", "", { description: "новое" }],
      [anna, "post", "/purchases", { item: "Хлеб", amount: 100 }],
      [anna, "post", "/claims", { itemId: "any", claimType: "take" }],
      [anna, "post", `/blocks/${blockId}/items`, { name: "Котелок", data: {} }],
      [anna, "patch", `/blocks/${blockId}/items`, { updateBlock: true, config: {} }],
      [anna, "put", "/responses", { attending: "yes" }],
      [anna, "post", "/invites", { username: "boris_test" }],
      [owner, "put", "/access", { password: "" }],
      [owner, "del", `/participants?userId=${annaId}`],
    ]) {
      const res = await client[method](old.url + path, body);
      assert.equal(res.status, 409, `${method} ${path}: ${res.text}`);
      assert.equal(res.json.error, "Тусовка в архиве — изменить ничего нельзя");
    }

    const transfer = await anna.post(`${old.url}/transfers`, { toUserId: ownerId, amount: 300 });
    assert.equal(transfer.status, 201, transfer.text);
    assert.equal((await anna.del(`${old.url}/transfers?transferId=${transfer.json.id}`)).status, 200);

    // Вернуть может только организатор; после этого сама в архив не уходит.
    assert.equal((await anna.patch(old.url, { archived: false })).status, 403);
    assert.equal((await owner.patch(old.url, { archived: false })).status, 200);
    assert.equal((await getEvent(owner, old)).archivedAt, null);
    await sleep(2500);
    assert.equal((await getEvent(owner, old)).archivedAt, null);
    assert.equal((await anna.patch(old.url, { description: "вернулись" })).status, 200);
  });

  test("архив не сдвигает «последнюю активность»", async () => {
    const event = await trip("Давний поход", ago(60), ago(58));
    const before = (await getEvent(owner, event)).lastActivity;
    await waitFor("архив", async () => (await getEvent(owner, event)).archivedAt);
    assert.equal((await getEvent(owner, event)).lastActivity, before);
  });
});

describe("напоминание о долгах", () => {
  test("на следующий день после окончания бот один раз пишет тем, кто не перевёл", async () => {
    // Даты — в самом конце: иначе задача может успеть отметить напоминание до покупок.
    const event = await trip("Вчерашний сплав", "", "", anna, boris);
    const old = await trip("Давний сплав с долгами", "", "", anna);
    const ownerId = await idOf(owner);
    for (const [e, clients] of [
      [event, [owner, anna, boris]],
      [old, [owner, anna]],
    ]) {
      for (const c of clients) assert.equal((await c.put(`${e.url}/responses`, { attending: "yes" })).status, 200);
      const food = await addBlock(owner, e, "food");
      await addItem(owner, e, food, "Продукты", { cost: 900, buyerUserId: ownerId });
    }
    // Борис уже перевёл свою долю — ему не пишем.
    assert.equal((await boris.post(`${event.url}/transfers`, { toUserId: ownerId, amount: 300 })).status, 201);
    await linkChat(event, -800);
    await setDates(event, ago(3), ago(1));
    await setDates(old, ago(12), ago(10));

    const [message] = await waitFor("напоминание Ане", () => about("Вчерашний сплав", people.anna.id).length && about("Вчерашний сплав", people.anna.id));
    assert.match(message.text, /Осталось перевести:\n• Owner — 300\u00a0BYN/);
    assert.ok(message.text.endsWith(`${app.base}/event/${event.id}/money`), message.text);

    await sleep(2500); // ещё пара проверок — второго напоминания нет
    assert.equal(about("Вчерашний сплав", people.anna.id).length, 1);
    assert.equal(about("Вчерашний сплав", people.boris.id).length, 0);
    assert.equal(about("Вчерашний сплав", people.owner.id).length, 0);
    // Тусовка закончилась больше недели назад — про неё не пишем.
    assert.equal(about("Давний сплав с долгами", people.anna.id).length, 0);

    // В общий чат — кто кому переводит, один раз.
    const chat = about("Вчерашний сплав", -800).filter((m) => /закончилась/.test(m.text));
    assert.equal(chat.length, 1);
    assert.match(chat[0].text, /^Тусовка «Вчерашний сплав» закончилась. Кто кому переводит:\n• Аня → Owner: 300\u00a0BYN\n/);
  });
});

describe("напоминания перед тусовкой", () => {
  test("за 3 дня — тем, кто не заполнил опросник, и сводка в общий чат", async () => {
    const event = await trip("Сплав по реке", "", "", anna, boris);
    const { blocks } = await getEvent(anna, event);
    const transport = blocks.find((b) => b.type === "transport").id;
    const answered = await anna.put(`${event.url}/responses`, { blockId: transport, response: { seats: 0 } });
    assert.equal(answered.status, 200, answered.text);
    // Заполненным опросник считается только после «Сохранить ответы».
    assert.equal((await anna.put(`${event.url}/responses`, { surveyDone: true })).status, 200);
    assert.equal((await boris.put(`${event.url}/responses`, { attending: "no" })).status, 200);
    await linkChat(event, -600);
    await setDates(event, addDays(today, 3), addDays(today, 5));

    const [message] = await waitFor("напоминание организатору", () => {
      const found = about("Сплав по реке", people.owner.id);
      return found.length && found;
    });
    assert.match(message.text, /^До тусовки «Сплав по реке» осталось 3 дня, а опросник ещё не заполнен/);
    assert.ok(message.text.endsWith(`${app.base}/event/${event.id}/survey`), message.text);
    const summaries = () => about("Сплав по реке", -600).filter((m) => m.text.startsWith("📋"));
    const [summary] = await waitFor("сводка в чат", () => summaries().length && summaries());
    assert.match(summary.text, /^📋 «Сплав по реке» · .* · Селигер\n\nЕдут \(2\): Owner, Аня\nНе едут: Борис/);

    await sleep(2500); // ещё пара проверок — повторов нет
    assert.equal(about("Сплав по реке", people.owner.id).length, 1);
    assert.equal(summaries().length, 1);
    assert.equal(about("Сплав по реке", people.anna.id).length, 0, "Аня заполнила опросник");
    assert.equal(about("Сплав по реке", people.boris.id).length, 0, "Борис не едет");
  });

  test("накануне — что не упаковано и не куплено; бота удалили из чата — чат отключается", async () => {
    const event = await trip("Поход на Ладогу", "", "", anna, boris);
    const annaId = await idOf(anna);
    const { blocks } = await getEvent(owner, event);
    const gear = blocks.find((b) => b.type === "equipment").id;
    const pot = await addItem(owner, event, gear, "Котелок");
    const tent = await addItem(owner, event, gear, "Палатка");
    for (const item of [pot, tent]) {
      const res = await anna.post(`${event.url}/claims`, { blockItemId: item, claimType: "bring" });
      assert.ok(res.status < 300, res.text);
    }
    assert.ok((await anna.post(`${event.url}/claims`, { blockItemId: tent, claimType: "packed" })).status < 300);
    const food = blocks.find((b) => b.type === "food").id;
    await addItem(owner, event, food, "Хлеб", { buyerUserId: annaId });
    await addItem(owner, event, food, "Соль", { buyerUserId: annaId, bought: true });
    const alcohol = blocks.find((b) => b.type === "alcohol").id;
    await addItem(owner, event, alcohol, "Вино", { buyerUserId: annaId });
    await linkChat(event, -700);
    app.telegram.kickedFrom.add("-700");
    await setDates(event, addDays(today, 1), addDays(today, 2));

    const pack = await waitFor("напоминание про вещи", () =>
      about("Поход на Ладогу", people.anna.id).find((m) => m.text.startsWith("Завтра"))
    );
    assert.match(pack.text, /Не забудь взять:\n• Котелок\n/);
    assert.match(pack.text, /Ещё купить:\n• Хлеб\n• Вино\n/);
    assert.doesNotMatch(pack.text, /Палатка|Соль/);
    assert.ok(pack.text.endsWith(`${app.base}/event/${event.id}/packing`), pack.text);
    await waitFor("чат отключён", async () => !(await chatLinked(event)));

    await sleep(2500);
    const packs = (id) => about("Поход на Ладогу", id).filter((m) => m.text.startsWith("Завтра"));
    assert.equal(packs(people.anna.id).length, 1);
    assert.equal(packs(people.boris.id).length, 0, "у Бориса ничего нет");
  });
});

describe("архив на экране", () => {
  test("плашка вместо кнопок правки, группа «Архив» в списке, организатор возвращает", async () => {
    const event = await trip("Архивный поход", ago(50), ago(45), anna);
    await waitFor("архив", async () => (await getEvent(owner, event)).archivedAt);
    await withScreen({ client: anna }, async (s) => {
      await s.open(`/event/${event.id}/dates`);
      await s.waitForText("Тусовка в архиве", "Селигер");
      const text = await s.text();
      assert.ok(!text.includes("Изменить"), text);
      assert.ok(!text.includes("Вернуть из архива"), "вернуть может только организатор");
    });
    await withScreen({ client: owner }, async (s) => {
      await s.open("/");
      await s.waitForText("Архив ·");
      assert.ok(!(await s.text()).includes("Архивный поход"), "архив свёрнут");
      await s.open(`/event/${event.id}/dates`);
      await s.press("Вернуть из архива");
      await waitFor("тусовка вернулась", async () => !(await s.text()).includes("Тусовка в архиве"));
      await s.waitForText("Изменить");
    });
  });
});
