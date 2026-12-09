// Бот: ссылка-приглашение, «Мои вещи» (/things и раздел на сайте), общий чат компании.
// Расчёты (src/lib/packing.ts, src/lib/chat-summary.ts) — напрямую, остальное — на сервере
// с поддельным Telegram (tests/helpers.mjs).
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { packLabel, packReminderText, packingList, packingMessage } from "../src/lib/packing.ts";
import { chatDebtsText, chatSummaryText } from "../src/lib/chat-summary.ts";
import { createBrowser } from "./browser.mjs";
import { addBlock, addItem, createApp, createEvent, people, say, sleep, waitFor } from "./helpers.mjs";

const names = { a: "Аня", b: "Борис", c: "Вика" };
const user = (id) => ({ id, nickname: names[id] });
const claim = (id, claimType, userId, data = {}) => ({ id, claimType, data: JSON.stringify(data), user: user(userId) });
const item = (id, name, data = {}, claims = []) => ({ id, name, data: JSON.stringify(data), claims });

const sample = {
  id: "ev1",
  title: "Сплав",
  blocks: [
    { id: "d", type: "date_place", config: JSON.stringify({ startDate: "2027-07-06", endDate: "2027-07-08", place: "Вуокса" }), items: [] },
    {
      id: "g",
      type: "equipment",
      config: "{}",
      items: [
        item("pot", "Котелок", { quantity: "2" }, [claim("c1", "bring", "a", { count: 2 }), claim("p1", "packed", "a")]),
        item("bag", "Спальник", { forEveryone: true }),
        item("gas", "Газ", { itemMode: "buy", buyerUserId: "a", quantity: "2 баллона" }),
        item("axe", "Топор"),
        item("saw", "Пила", { quantity: "3" }, [claim("c2", "bring", "b")]),
      ],
    },
    {
      id: "f",
      type: "food",
      config: "{}",
      items: [item("bread", "Хлеб", { buyerUserId: "a", quantity: "2 буханки" }), item("water", "Вода", { quantity: "5 л" })],
    },
  ],
  participants: [
    { attending: "yes", user: user("a"), surveyResponses: [] },
    { attending: "unknown", user: user("b"), surveyResponses: [] },
    { attending: "no", user: user("c"), surveyResponses: [] },
  ],
};

describe("расчёты", () => {
  test("«Мои вещи»: что взять (своё и «у каждого своё») и что купить", () => {
    const list = packingList(sample, "a");
    assert.deepEqual(
      list.map((i) => [packLabel(i), i.buy, i.bought, i.everyone, !!i.packedClaimId]),
      [
        ["Котелок × 2", false, false, false, true],
        ["Спальник", false, false, true, false],
        ["Газ — 2 баллона", true, true, false, false],
        ["Хлеб — 2 буханки", true, false, false, false],
      ]
    );
    assert.deepEqual(packingList(sample, "b").map(packLabel), ["Спальник", "Пила"]);
  });

  test("сообщение бота и напоминание накануне — только неупакованное", () => {
    const list = packingList(sample, "a");
    const message = packingMessage({ id: "ev1", title: "Сплав", dates: "6–8 июля" }, list, "https://t.example/");
    assert.match(message.text, /^🎒 «Сплав» · 6–8 июля\n\nВзять:\n✅ Котелок × 2\n▫️ Спальник \(у каждого своё\)\n/);
    assert.match(message.text, /Купить:\n▫️ Газ — 2 баллона\n▫️ Хлеб — 2 буханки \(не куплено\)\n/);
    assert.match(message.text, /Упаковано 1 из 4/);
    assert.ok(message.text.endsWith("\nhttps://t.example/event/ev1/packing"));
    assert.deepEqual(message.keyboard.flat().map((b) => b.callback_data), ["pack:pot", "pack:bag", "pack:gas", "pack:bread"]);

    const text = packReminderText({ id: "ev1", title: "Сплав" }, list, "https://t.example");
    assert.match(text, /^Завтра — «Сплав»/);
    assert.match(text, /Не забудь взять:\n• Спальник \(у каждого своё\)\n• Газ — 2 баллона\n/);
    assert.match(text, /Ещё купить:\n• Хлеб — 2 буханки\n/);
    assert.doesNotMatch(text, /Котелок/);
    const packedAll = list.map((i) => ({ ...i, packedClaimId: "x" }));
    assert.equal(packReminderText({ id: "ev1", title: "Сплав" }, packedAll), null);
  });

  test("сводка для чата: кто едет, чего не хватает, кто кому переводит", () => {
    const pending = [{ fromUserId: "b", toUserId: "a", amount: 250.5 }];
    const text = chatSummaryText(sample, pending, "https://t.example");
    assert.match(text, /^📋 «Сплав» · 6–8 июля · Вуокса\n\n/);
    assert.match(text, /Едут \(1\): Аня\nЕщё не ответили \(1\): Борис\nНе едут: Вика\n/);
    assert.match(text, /Не хватает вещей:\n• Топор — никто не берёт\n• Пила — 1 из 3\n/);
    assert.match(text, /Никто не взялся купить:\n• Вода — 5 л\n/);
    assert.match(text, /Кто кому переводит:\n• Борис → Аня: 250[.,]5\u00a0BYN\n/);
    assert.ok(text.endsWith("\nhttps://t.example/event/ev1"));
    assert.match(chatDebtsText(sample, pending), /^Тусовка «Сплав» закончилась. Кто кому переводит:\n• Борис → Аня: 250[.,]5\u00a0BYN/);
    assert.equal(chatDebtsText(sample, []), null);
    // Суммы — в валюте тусовки.
    assert.match(chatDebtsText({ ...sample, currency: "USD" }, pending), /• Борис → Аня: 250[.,]5\u00a0USD/);
  });
});

const app = await createApp();
const withScreen = await createBrowser(app);
const vika = { id: 1005, first_name: "Вика", username: "vika_test" };
const stranger = { id: 1099, first_name: "Незнакомец" };
let owner, anna, boris;

before(async () => {
  await app.start();
  owner = await app.login(people.owner);
  anna = await app.login(people.anna);
  boris = await app.login(people.boris);
});

// Пишет боту и ждёт ответ в том же чате (с нужным текстом, если задан).
async function ask(person, text, chat = { id: person.id, type: "private" }, match = /./) {
  const from = app.telegram.messages.length;
  say(app, person, text, chat);
  return waitFor(`ответ бота на «${text}»`, () =>
    app.telegram.messages
      .slice(from)
      .find((m) => String(m.chat_id) === String(chat.id) && match.test(m.text))
  );
}
const linkInfo = async (client, event) => (await client.get(`${event.url}/telegram`)).json;
const join = async (client, event) =>
  assert.equal((await client.post("/api/events/join", { code: event.code })).status, 201);

describe("ссылка-приглашение", () => {
  test("открывает тусовку без номера и пароля; после смены пароля старая не работает", async () => {
    const event = await createEvent(owner, { title: "Сплав по реке" });
    assert.equal((await owner.put(`${event.url}/access`, { password: "secret1" })).status, 200);
    const info = await linkInfo(owner, event);
    assert.equal(info.bot, "test_bot");
    assert.equal(info.chatLinked, false);
    assert.match(info.inviteUrl, new RegExp(`^https://t\\.me/test_bot\\?start=join_${event.code}_[\\w-]{16}$`));
    assert.equal((await boris.get(`${event.url}/telegram`)).status, 403);
    const payload = info.inviteUrl.split("start=")[1];

    // Вика ещё ни разу не заходила на сайт — аккаунт появится сам.
    const joined = await ask(vika, `/start ${payload}`);
    assert.match(joined.text, /^Готово! Ты в тусовке «Сплав по реке»/);
    assert.ok(joined.text.endsWith(`${app.base}/event/${event.id}/survey`), joined.text);
    const vikaClient = await app.login(vika);
    assert.ok((await vikaClient.get("/api/events")).json.some((e) => e.id === event.id));
    assert.match((await ask(vika, `/start ${payload}`)).text, /^Ты уже в тусовке «Сплав по реке»/);

    assert.match((await ask(people.boris, `/start join_${event.code}_${"A".repeat(16)}`)).text, /не работает/);
    assert.equal((await owner.put(`${event.url}/access`, { password: "secret2" })).status, 200);
    assert.match((await ask(people.boris, `/start ${payload}`)).text, /не работает/);
    const fresh = (await linkInfo(owner, event)).inviteUrl;
    assert.notEqual(fresh, info.inviteUrl);
    assert.match((await ask(people.boris, `/start ${fresh.split("start=")[1]}`)).text, /^Готово!/);
    const { participants } = (await owner.get(event.url)).json;
    assert.equal(participants.find((p) => p.user.nickname === "Борис").attending, "yes");
  });
});

describe("мои вещи", () => {
  test("/things: список с кнопками «упаковано» — те же отметки, что на сайте", async () => {
    const event = await createEvent(owner, { title: "Поход за грибами" });
    await join(anna, event);
    const annaId = (await anna.me()).userId;
    const gear = await addBlock(owner, event, "equipment");
    const pot = await addItem(owner, event, gear, "Котелок", { quantity: "2" });
    const bag = await addItem(owner, event, gear, "Спальник", { forEveryone: true });
    const claimed = await anna.post(`${event.url}/claims`, { blockItemId: pot, claimType: "bring", data: { count: 2 } });
    assert.ok(claimed.status < 300, claimed.text);
    const food = await addBlock(owner, event, "food");
    const bread = await addItem(owner, event, food, "Хлеб", { quantity: "2 буханки", buyerUserId: annaId });

    const message = await ask(people.anna, "/things", undefined, /Поход за грибами/);
    assert.match(message.text, /Взять:\n▫️ Котелок × 2\n▫️ Спальник \(у каждого своё\)\n/);
    assert.match(message.text, /Купить:\n▫️ Хлеб — 2 буханки \(не куплено\)\n/);
    assert.match(message.text, /Упаковано 0 из 3/);
    const buttons = message.reply_markup.inline_keyboard.flat();
    assert.deepEqual(buttons.map((b) => b.callback_data), [`pack:${pot}`, `pack:${bag}`, `pack:${bread}`]);

    const press = (id, messageId) =>
      app.telegram.push({
        callback_query: {
          id: `q${messageId}`,
          from: people.anna,
          message: { message_id: messageId, chat: { id: people.anna.id, type: "private" } },
          data: `pack:${id}`,
        },
      });
    const edited = (messageId) =>
      waitFor("сообщение обновилось", () =>
        app.telegram.calls.find((c) => c.method === "editMessageText" && c.params.message_id === messageId)
      );
    press(pot, 501);
    assert.match((await edited(501)).params.text, /✅ Котелок × 2[\s\S]*Упаковано 1 из 3/);
    const answer = app.telegram.calls.find((c) => c.method === "answerCallbackQuery" && c.params.callback_query_id === "q501");
    assert.equal(answer.params.text, "Упаковано ✅");
    const packedOnSite = async () =>
      (await anna.get(event.url)).json.blocks
        .flatMap((b) => b.items)
        .find((i) => i.id === pot)
        .claims.some((c) => c.claimType === "packed" && c.user.id === annaId);
    assert.equal(await packedOnSite(), true);

    // На сайте — тот же список; отметка из бота уже стоит.
    // Первый заход открыл бы опросник — он уже позади.
    assert.equal((await anna.post(`${event.url}/visit`)).status, 200);
    await withScreen({ client: anna }, async (s) => {
      await s.open(`/event/${event.id}/packing`);
      await s.waitForText("Мои вещи", "Упаковано 1 из 3", "Котелок", "у каждого своё", "Хлеб", "не куплено");
      await s.click('[aria-label="Спальник"]');
      await s.waitForText("Упаковано 2 из 3");
    });

    press(pot, 502);
    assert.match((await edited(502)).params.text, /▫️ Котелок × 2[\s\S]*Упаковано 1 из 3/);
    assert.equal(await packedOnSite(), false);

    // «мои вещи» обычным текстом тоже работает; незнакомцу — сначала войти.
    assert.match((await ask(people.anna, "Мои вещи", undefined, /Поход за грибами/)).text, /✅ Спальник/);
    assert.match((await ask(stranger, "/things")).text, /^Сначала войди на сайте/);
  });
});

describe("общий чат", () => {
  test("/link, /summary, переезд в супергруппу, /unlink, бота удалили из чата", async () => {
    const event = await createEvent(owner, { title: "Байдарки" });
    await join(anna, event);
    await addBlock(owner, event, "date_place", { startDate: "2027-07-06", endDate: "2027-07-08", place: "Вуокса" });
    const gear = await addBlock(owner, event, "equipment");
    await addItem(owner, event, gear, "Топор");

    const group = { id: -500, type: "group", title: "Друзья" };
    const membership = (chat, before, now) =>
      app.telegram.push({
        my_chat_member: {
          chat,
          from: people.owner,
          date: 0,
          old_chat_member: { status: before, user: { id: 1, is_bot: true, first_name: "Bot" } },
          new_chat_member: { status: now, user: { id: 1, is_bot: true, first_name: "Bot" } },
        },
      });
    membership(group, "left", "member");
    await waitFor("приветствие в чате", () =>
      app.telegram.messages.find((m) => m.chat_id === -500 && /\/link <номер>/.test(m.text))
    );

    assert.match((await ask(people.boris, `/link ${event.code}`, group)).text, /^Не получилось/);
    assert.match((await ask(people.anna, `/link ${event.code}`, group)).text, /^Готово: тусовка «Байдарки» подключена/);
    assert.equal((await linkInfo(owner, event)).chatLinked, true);
    assert.equal("chatId" in (await owner.get(event.url)).json, false, "номер чата наружу не отдаём");

    const summary = await ask(people.boris, "/summary@test_bot", group);
    assert.match(summary.text, /^📋 «Байдарки» · 6–8 июля · Вуокса\n\nЕдут \(2\): Owner, Аня\n/);
    assert.match(summary.text, /Не хватает вещей:\n• Топор — никто не берёт/);
    assert.ok(summary.text.endsWith(`${app.base}/event/${event.id}`), summary.text);

    // Команда другому боту — не нам.
    const before = app.telegram.messages.length;
    say(app, people.boris, "/summary@other_bot", group);
    await sleep(1500);
    assert.equal(app.telegram.messages.length, before);

    // Группа стала супергруппой — номер чата сменился.
    const supergroup = { id: -100500, type: "supergroup", title: "Друзья" };
    app.telegram.push({ message: { message_id: 9, chat: group, migrate_to_chat_id: supergroup.id } });
    assert.match((await ask(people.boris, "/summary", supergroup)).text, /^📋 «Байдарки»/);

    assert.match((await ask(people.boris, "/unlink", supergroup)).text, /не подключено тусовок, в которых вы участвуете/);
    assert.match((await ask(people.anna, "/unlink", supergroup)).text, /^Тусовка «Байдарки» отключена/);
    assert.match((await ask(people.anna, "/summary", supergroup)).text, /не подключена ни одна тусовка/);
    assert.equal((await linkInfo(owner, event)).chatLinked, false);

    await ask(people.anna, `/link ${event.code}`, supergroup, /^Готово/);
    membership(supergroup, "member", "kicked");
    await waitFor("чат отключён", async () => !(await linkInfo(owner, event)).chatLinked);
  });
});
