import assert from "node:assert/strict";
import { before, test } from "node:test";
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

// Все трое одновременно занимают последнее место.
async function race(itemId, claimType) {
  const results = await Promise.all(users.map((u) => claim(u, itemId, claimType)));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409]);
  assert.equal((await claimsOf(itemId)).length, 1);
}

test("последнее место в машине достаётся одному", async () => {
  for (let i = 0; i < 10; i++) await race(await car(2), "book_seat");
});

test("последнее место в палатке достаётся одному", async () => {
  for (let i = 0; i < 10; i++) {
    await race(await addItem(owner, event, tents, "Палатка", { totalSeats: 1 }), "book_spot");
  }
});

test("мест в машине на одно меньше: одно занимает водитель", async () => {
  const id = await car(3);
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
  const id = await car(2);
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

test("автобус без ограничения мест", async () => {
  const id = await addItem(owner, event, transport, "Автобус", { transportType: "other" });
  for (const user of users) assert.equal((await claim(user, id, "book_seat")).status, 200);
});

test("туда-обратно: места туда и обратно считаются отдельно", async () => {
  const id = await addItem(owner, event, transport, "Машина", { transportType: "car", totalSeats: 2, direction: "both" });
  const [, anna, gosha] = users;
  assert.equal((await claim(anna, id, "book_seat")).status, 200);
  assert.equal((await claim(gosha, id, "book_seat")).status, 409);
  assert.equal((await claim(gosha, id, "book_seat_back")).status, 200);
  assert.equal((await claim(owner, id, "book_seat_back")).status, 409);
});
