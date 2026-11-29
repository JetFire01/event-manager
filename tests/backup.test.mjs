import assert from "node:assert/strict";
import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, before, beforeEach, test } from "node:test";
import { createClient } from "@libsql/client";
import { addBlock, addItem, createApp, createEvent, people, sleep, waitFor } from "./helpers.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;
const app = await createApp();
const { telegram } = app;
const mainDb = app.dbPath;
const statePath = `${mainDb}.last-backup`;
const received = join(app.dir, "received.db");

before(async () => {
  await app.start();
  const owner = await app.login(people.owner);
  const event = await createEvent(owner);
  await addItem(owner, event, await addBlock(owner, event, "equipment"), "Котёл");
  await app.stop();
});

beforeEach(() => {
  telegram.documents.length = 0;
  telegram.messages.length = 0;
  telegram.documentMode = "ok";
  app.dbPath = mainDb;
  rmSync(statePath, { force: true });
});
afterEach(() => app.stop());

const start = (env) => app.start({ BACKUP_FIRST_CHECK_MS: "300", ...env });
const sentBackup = () => waitFor("копия базы", () => telegram.documents[0]);
const failureNotice = () => waitFor("сообщение об ошибке", () => telegram.messages[0]);
const sentDaysAgo = (days) =>
  writeFileSync(statePath, new Date(Date.now() - days * DAY_MS).toISOString());

async function query(path, sql) {
  const db = createClient({ url: `file:${path}` });
  try {
    return (await db.execute(sql)).rows;
  } finally {
    db.close();
  }
}

async function dump(path) {
  const tables = await query(
    path,
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
  );
  const result = {};
  for (const { name } of tables) {
    const rows = await query(path, `SELECT * FROM "${name}"`);
    result[name] = rows.map((r) => JSON.stringify(r)).sort();
  }
  return result;
}

async function nothingSent() {
  await sleep(2000);
  assert.equal(telegram.documents.length, 0);
}

test("первая копия приходит одному человеку и совпадает с базой", async () => {
  const before = await dump(mainDb);
  assert.ok(before.User.length && before.BlockItem.length);
  await start();
  const doc = await sentBackup();
  assert.equal(doc.chatId, "1001");
  assert.match(doc.name, /^tusovka-\d{4}-\d\d-\d\d\.db$/);
  writeFileSync(received, doc.data);
  assert.deepEqual(await dump(received), before);
  await waitFor("отметка об отправке", () => existsSync(statePath));
  assert.ok(Math.abs(Date.now() - Date.parse(readFileSync(statePath, "utf8").trim())) < 30_000);
  assert.deepEqual(readdirSync(app.dir).filter((f) => f.includes("backup-tmp")), []);

  await app.stop();
  telegram.documents.length = 0;
  await start();
  await nothingSent(); // после перезапуска не повторяется
});

test("через 29 дней копии ещё нет", async () => {
  sentDaysAgo(29);
  await start();
  await nothingSent();
});

test("через 31 день приходит новая копия", async () => {
  sentDaysAgo(31);
  await start();
  await sentBackup();
});

test("испорченная отметка не мешает отправке", async () => {
  writeFileSync(statePath, "garbage");
  await start();
  await sentBackup();
});

test("в копию попадают записи, которые ещё в WAL", async () => {
  app.dbPath = join(app.dir, "wal.db");
  copyFileSync(mainDb, app.dbPath);
  const db = createClient({ url: `file:${app.dbPath}` });
  try {
    await db.execute("PRAGMA journal_mode=wal");
    await db.execute(`UPDATE "User" SET nickname = 'из WAL'`);
    await start();
    writeFileSync(received, (await sentBackup()).data);
    assert.equal((await query(received, 'SELECT nickname FROM "User"'))[0].nickname, "из WAL");
    await app.stop();
  } finally {
    db.close();
  }
});

for (const mode of ["fail", "drop"]) {
  test(`сбой Telegram (${mode}): сообщение владельцу, сайт работает`, async () => {
    telegram.documentMode = mode;
    await start();
    const notice = await failureNotice();
    assert.equal(notice.chat_id, "1001");
    assert.match(notice.text, /Не получилось/);
    assert.ok(!existsSync(statePath));
    assert.deepEqual(readdirSync(app.dir).filter((f) => f.includes("backup-tmp")), []);
    assert.equal((await app.client().get("/api/auth/me")).status, 200);
    assert.doesNotMatch(app.log + notice.text, /1:test/); // токен бота не утекает

    await app.stop();
    telegram.documentMode = "ok";
    await start();
    await sentBackup();
  });
}

test("повреждённая база не отправляется", async () => {
  app.dbPath = join(app.dir, "bad.db");
  const bytes = readFileSync(mainDb);
  for (let i = 4096 * 3; i < bytes.length; i++) bytes[i] ^= 0x5a;
  writeFileSync(app.dbPath, bytes);
  await start();
  assert.match((await failureNotice()).text, /Не получилось/);
  assert.equal(telegram.documents.length, 0);
});

test("без админа копии выключены", async () => {
  await start({ ADMIN_TELEGRAM_IDS: "" });
  await nothingSent();
  assert.match(app.log, /копии выключены/);
});

test("сайт запускается на восстановленной копии", async () => {
  await start();
  const doc = await sentBackup();
  await app.stop();
  app.dbPath = join(app.dir, "restored.db");
  writeFileSync(app.dbPath, doc.data);
  await app.start();
  const owner = await app.login(people.owner);
  assert.equal((await owner.get("/api/events")).json.length, 1);
});
