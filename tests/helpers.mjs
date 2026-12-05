import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, mkdtempSync } from "node:fs";
import http from "node:http";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { after } from "node:test";

export { sleep };

const WORK = process.env.TUSOVKA_TEST_DIR;
if (!WORK) throw new Error("Запускай через npm test");

export const people = {
  owner: { id: 1001, first_name: "Owner", username: "Owner_Test" },
  anna: { id: 1002, first_name: "Аня", username: "anna_test" },
  boris: { id: 1003, first_name: "Борис", username: "boris_test" },
  gosha: { id: 1004, first_name: "Гоша" }, // без @username
};

export async function waitFor(what, fn, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Не дождались: ${what}`);
    await sleep(50);
  }
}

// Поддельный Telegram Bot API.
class FakeTelegram {
  messages = [];
  calls = []; // все вызовы, кроме getUpdates: { method, params }
  kickedFrom = new Set(); // чаты, откуда бота удалили: sendMessage туда — 403
  documents = [];
  documentMode = "ok"; // "fail" — Telegram отказывает, "drop" — обрыв связи
  #updates = [];
  #nextId = 1;
  #wake = new Set();

  async listen() {
    this.server = http.createServer((req, res) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        this.#handle(req, res, Buffer.concat(chunks)).catch((err) => {
          console.error("[fake telegram]", err);
          res.destroy();
        });
      });
    });
    await new Promise((r) => this.server.listen(0, "127.0.0.1", r));
    this.url = `http://127.0.0.1:${this.server.address().port}`;
  }

  close() {
    this.server.closeAllConnections();
    this.server.close();
  }

  push(update) {
    this.#updates.push({ update_id: this.#nextId++, ...update });
    for (const wake of this.#wake) wake();
  }

  async #handle(req, res, body) {
    const reply = (data) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(data));
    };
    const ok = (result = true) => reply({ ok: true, result });
    const method = req.url.split("/").pop();

    if (method === "sendDocument") {
      if (this.documentMode === "drop") return void req.socket.destroy();
      if (this.documentMode === "fail") {
        return reply({ ok: false, error_code: 413, description: "Request Entity Too Large" });
      }
      const form = await new Response(body, {
        headers: { "content-type": req.headers["content-type"] },
      }).formData();
      const file = form.get("document");
      this.documents.push({
        chatId: form.get("chat_id"),
        caption: form.get("caption"),
        name: file.name,
        data: Buffer.from(await file.arrayBuffer()),
      });
      return ok({});
    }

    const params = JSON.parse(body.toString() || "{}");
    if (method !== "getUpdates") this.calls.push({ method, params });
    if (method === "getMe") return ok({ id: 1, is_bot: true, username: "test_bot" });
    if (method === "getUpdates") {
      const pending = () => this.#updates.filter((u) => u.update_id >= (params.offset || 0));
      if (!pending().length) {
        let wake;
        const pushed = new Promise((r) => this.#wake.add((wake = r)));
        await Promise.race([pushed, sleep(1000)]);
        this.#wake.delete(wake);
      }
      this.#updates = pending();
      return ok(this.#updates);
    }
    if (method === "sendMessage") {
      if (this.kickedFrom.has(String(params.chat_id))) {
        return reply({ ok: false, error_code: 403, description: "Forbidden: bot was kicked from the group chat" });
      }
      this.messages.push(params);
      return ok({ message_id: this.messages.length, chat: { id: params.chat_id } });
    }
    ok();
  }
}

// Браузер одного человека: помнит куку сессии.
class Client {
  cookie = "";
  setCookie = "";
  #base;

  constructor(base) {
    this.#base = base;
  }

  async call(method, path, body) {
    const res = await fetch(this.#base + path, {
      method,
      headers: { "content-type": "application/json", cookie: this.cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) {
      this.setCookie = setCookie;
      this.cookie = setCookie.split(";")[0];
    }
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: res.status, json, text };
  }

  get = (path) => this.call("GET", path);
  post = (path, body) => this.call("POST", path, body);
  put = (path, body) => this.call("PUT", path, body);
  patch = (path, body) => this.call("PATCH", path, body);
  del = (path) => this.call("DELETE", path);

  async me() {
    return (await this.get("/api/auth/me")).json.user;
  }
}

// Поддельный Open-Meteo (поиск места и прогноз). places: название → место; без
// совпадения место «не найдено». Прогноз — 16 дней с today, погода по кругу.
class FakeOpenMeteo {
  requests = [];
  places = new Map();
  today = new Date().toISOString().slice(0, 10);
  fail = false;

  async listen() {
    this.server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://x");
      this.requests.push(url);
      const send = (status, body) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (this.fail) return send(500, { error: true, reason: "test" });
      if (url.pathname === "/v1/search") {
        const place = this.places.get(url.searchParams.get("name"));
        return send(200, place ? { results: [place] } : {});
      }
      if (url.pathname === "/v1/forecast") {
        const time = Array.from({ length: 16 }, (_, i) => {
          const d = new Date(`${this.today}T00:00:00Z`);
          d.setUTCDate(d.getUTCDate() + i);
          return d.toISOString().slice(0, 10);
        });
        return send(200, {
          daily: {
            time,
            weather_code: time.map((_, i) => [0, 3, 61, 95][i % 4]),
            temperature_2m_max: time.map((_, i) => 20 + i),
            temperature_2m_min: time.map((_, i) => -i),
            precipitation_probability_max: time.map((_, i) => i * 5),
          },
        });
      }
      send(404, {});
    });
    await new Promise((r) => this.server.listen(0, "127.0.0.1", r));
    this.url = `http://127.0.0.1:${this.server.address().port}`;
  }

  close() {
    this.server.closeAllConnections();
    this.server.close();
  }
}

async function freePort() {
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  await new Promise((r) => server.close(r));
  return port;
}

// Production-сборка приложения на временной базе. Останавливается сама после тестов файла.
export async function createApp() {
  const dir = mkdtempSync(join(WORK, "run-"));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const telegram = new FakeTelegram();
  await telegram.listen();
  const weather = new FakeOpenMeteo();
  await weather.listen();

  const app = {
    dir,
    base,
    telegram,
    weather,
    dbPath: join(dir, "test.db"),
    log: "",
    client: () => new Client(base),

    async start(env = {}) {
      app.log = "";
      const proc = spawn(process.execPath, ["--max-old-space-size=256", "server.js"], {
        cwd: join(WORK, "app"),
        env: {
          PATH: process.env.PATH,
          NODE_ENV: "production",
          PORT: String(port),
          HOSTNAME: "127.0.0.1",
          DATABASE_URL: `file:${app.dbPath}`,
          JWT_SECRET: "only-for-tests-only-for-tests-only",
          COOKIE_SECURE: "0",
          TELEGRAM_BOT_TOKEN: "1:test",
          TELEGRAM_API_BASE: telegram.url,
          ADMIN_TELEGRAM_IDS: "1001, 1002",
          APP_URL: base,
          BACKUP_FIRST_CHECK_MS: "3600000",
          LIFECYCLE_FIRST_CHECK_MS: "3600000", // архив и напоминания — только где тест просит
          REMINDER_HOURS: "0-24", // тесты идут в любое время суток
          OPEN_METEO_BASE: weather.url,
          ...env,
        },
      });
      app.proc = proc;
      proc.stdout.on("data", (d) => (app.log += d));
      proc.stderr.on("data", (d) => (app.log += d));
      await waitFor(
        "запуск сервера",
        async () => {
          if (proc.exitCode !== null) throw new Error(`Сервер не запустился:\n${app.log}`);
          return fetch(base).then((r) => r.ok, () => false);
        },
        30_000
      );
    },

    async stop() {
      const { proc } = app;
      if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
      const exited = new Promise((r) => proc.once("exit", r));
      proc.kill();
      await exited;
    },

    async startLogin(client, mode = "login") {
      const secret = randomBytes(32).toString("hex");
      const res = await client.post("/api/auth/telegram/start", { mode, secret });
      assert.equal(res.status, 200, res.text);
      return { token: res.json.token, secret };
    },

    // Человек открывает бота по ссылке и жмёт «Подтвердить».
    async confirmInBot(token, person) {
      const chat = { id: person.id, type: "private" };
      telegram.push({ message: { message_id: 1, from: person, chat, text: `/start ${token}` } });
      const message = await waitFor("кнопка подтверждения в боте", () =>
        telegram.messages.find((m) => JSON.stringify(m.reply_markup ?? "").includes(`login:${token}`))
      );
      telegram.push({
        callback_query: {
          id: "1",
          from: person,
          message: { message_id: 2, chat },
          data: message.reply_markup.inline_keyboard[0][0].callback_data,
        },
      });
    },

    async finishLogin(client, request) {
      return waitFor("подтверждение входа", async () => {
        const res = await client.post("/api/auth/telegram/status", request);
        return res.json.status === "pending" ? null : res.json;
      });
    },

    async login(person) {
      const client = new Client(base);
      const request = await app.startLogin(client);
      await app.confirmInBot(request.token, person);
      assert.equal((await app.finishLogin(client, request)).status, "ok");
      return client;
    },
  };

  copyFileSync(join(WORK, "empty.db"), app.dbPath);
  after(async () => {
    await app.stop();
    telegram.close();
    weather.close();
  });
  process.on("exit", () => app.proc?.kill("SIGKILL"));
  return app;
}

// Сообщение боту от человека: в личке (chat — его id) или в группе.
export function say(app, person, text, chat = { id: person.id, type: "private" }) {
  app.telegram.push({ message: { message_id: app.telegram.calls.length + 1, from: person, chat, text } });
}

export async function createEvent(client, data = {}) {
  const res = await client.post("/api/events", { title: "Тест-сплав", ...data });
  assert.equal(res.status, 201, res.text);
  return { ...res.json, url: `/api/events/${res.json.id}` };
}

// Разделы, которые создаются вместе с тусовкой, не дублируем: берём готовый блок
// и задаём ему config. Остальные типы (алкоголь, старые блоки) создаём.
export async function addBlock(client, event, type, config = {}) {
  const { blocks } = (await client.get(event.url)).json;
  const existing = blocks?.find((b) => b.type === type);
  if (existing) {
    if (Object.keys(config).length > 0) {
      const res = await client.patch(`${event.url}/blocks/${existing.id}/items`, {
        updateBlock: true,
        config,
      });
      assert.equal(res.status, 200, res.text);
    }
    return existing.id;
  }
  const res = await client.post(`${event.url}/blocks`, { type, title: type, config });
  assert.equal(res.status, 201, res.text);
  return res.json.id;
}

export async function addItem(client, event, blockId, name, data = {}) {
  const res = await client.post(`${event.url}/blocks/${blockId}/items`, { name, data });
  assert.equal(res.status, 201, res.text);
  return res.json.id;
}

