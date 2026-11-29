import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { before, test } from "node:test";
import { createApp, people } from "./helpers.mjs";

const app = await createApp();
let owner, anna;
before(() => app.start());

test("вход через Telegram ставит сессию на год", async () => {
  owner = await app.login(people.owner);
  assert.match(owner.setCookie, /HttpOnly/i);
  assert.match(owner.setCookie, /Max-Age=31536000/i);
  assert.ok((await owner.me()).userId);
});

test("вход без @username в Telegram", async () => {
  const gosha = await app.login(people.gosha);
  assert.equal((await gosha.me()).nickname, "Гоша");
});

test("повторный вход не создаёт второго пользователя", async () => {
  const again = await app.login(people.owner);
  assert.equal((await again.me()).userId, (await owner.me()).userId);
});

test("админ — только из ADMIN_TELEGRAM_IDS", async () => {
  anna = await app.login(people.anna);
  assert.equal((await owner.me()).isAdmin, true);
  assert.equal((await anna.me()).isAdmin, true);
  const boris = await app.login(people.boris);
  assert.ok(!(await boris.me()).isAdmin);
});

test("заявка на вход одноразовая", async () => {
  const client = app.client();
  const request = await app.startLogin(client);
  await app.confirmInBot(request.token, people.owner);
  assert.equal((await app.finishLogin(client, request)).status, "ok");
  const res = await app.client().post("/api/auth/telegram/status", request);
  assert.equal(res.json.status, "expired");
});

test("чужой секрет не даёт сессию", async () => {
  const { token, secret } = await app.startLogin(app.client());
  await app.confirmInBot(token, people.owner);
  const thief = app.client();
  const res = await thief.post("/api/auth/telegram/status", {
    token,
    secret: randomBytes(32).toString("hex"),
  });
  assert.equal(res.json.status, "expired");
  assert.equal(thief.cookie, "");
  assert.equal((await app.finishLogin(app.client(), { token, secret })).status, "ok");
});

test("без подтверждения в боте вход не происходит", async () => {
  const client = app.client();
  const request = await app.startLogin(client);
  const res = await client.post("/api/auth/telegram/status", request);
  assert.equal(res.json.status, "pending");
  assert.equal(client.cookie, "");
});

test("входа по PIN больше нет", async () => {
  for (const path of ["login", "register"]) {
    const res = await app.client().post(`/api/auth/${path}`, { nickname: "Zed", pin: "1234" });
    assert.equal(res.status, 404);
  }
});

test("смена ника: свой можно, чужой нельзя", async () => {
  const { userId } = await owner.me();
  const own = await owner.patch("/api/users", { userId, nickname: "Новый ник" });
  assert.equal(own.status, 200);
  assert.equal((await owner.me()).nickname, "Новый ник");
  const boris = await app.login(people.boris);
  const foreign = await boris.patch("/api/users", { userId, nickname: "Взлом" });
  assert.equal(foreign.status, 403);
  assert.equal((await owner.me()).nickname, "Новый ник");
});

test("сессия переживает перезапуск сервера", async () => {
  await app.stop();
  await app.start();
  assert.ok(await owner.me());
  assert.ok(await anna.me());
});

test("чужая или испорченная кука не пускает", async () => {
  const client = app.client();
  client.cookie = owner.cookie.slice(0, -6) + "AAAAAA";
  assert.equal(await client.me(), null);
});

test("выход завершает сессию", async () => {
  assert.equal((await anna.post("/api/auth/logout")).status, 200);
  assert.equal(await anna.me(), null);
  assert.ok(await owner.me());
});

test("слишком много заявок на вход блокируются", async () => {
  const client = app.client();
  const statuses = [];
  for (let i = 0; i < 25; i++) {
    const secret = randomBytes(32).toString("hex");
    statuses.push((await client.post("/api/auth/telegram/start", { secret })).status);
  }
  assert.ok(statuses.includes(200));
  assert.equal(statuses.at(-1), 429);
});
