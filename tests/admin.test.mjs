import assert from "node:assert/strict";
import { before, test } from "node:test";
import { addBlock, addItem, createApp, createEvent, people } from "./helpers.mjs";

const app = await createApp();
let admin, boris, event;

before(async () => {
  await app.start();
  admin = await app.login(people.owner);
  boris = await app.login(people.boris);
  event = await createEvent(boris, { title: "Тусовка Бориса" });
  await addItem(boris, event, await addBlock(boris, event, "equipment"), "Секретный котёл");
});

test("список всех тусовок видит только админ", async () => {
  assert.equal((await app.client().get("/api/admin/events")).status, 403);
  assert.equal((await boris.get("/api/admin/events")).status, 403);
  const res = await admin.get("/api/admin/events");
  assert.equal(res.status, 200);
  const row = res.json.find((e) => e.code === event.code);
  assert.equal(row.participantCount, 1);
});

test("в сводке нет содержимого тусовок", async () => {
  const { text } = await admin.get("/api/admin/events");
  assert.doesNotMatch(text, /Секретный котёл|passwordHash/);
});

test("админ не может открыть чужую тусовку", async () => {
  assert.equal((await admin.get(event.url)).status, 403);
});

test("удаление: только админ и только с верным номером", async () => {
  const url = `/api/admin/events/${event.id}?confirm=`;
  assert.equal((await boris.del(url + event.code)).status, 403);
  assert.equal((await admin.del(url + "000")).status, 400);
  assert.equal((await boris.get(event.url)).status, 200);
  assert.equal((await admin.del(url + event.code)).status, 200);
  assert.notEqual((await boris.get(event.url)).status, 200);
});
