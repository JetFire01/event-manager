// Английская версия: переводы и ошибки сервера (src/lib/i18n.ts напрямую, без сервера).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { serverError } from "../src/lib/i18n.ts";

const root = join(import.meta.dirname, "..");
const cyrillic = /[А-Яа-яЁё]/;

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith(".ts") ? [join(dir, e.name)] : []
  );
}

// Технические ошибки (кривой запрос), обычному пользователю не встречаются.
const technical = [
  "обязател",
  "numDays",
  "Можно изменять только свою учётную запись",
  "Можно удалить только свою учётную запись",
  "Неизвестный тип блока",
  "Некорректный ответ",
  "Нельзя переместить",
  "Нет данных",
  "Описание и даты должны быть строками",
];

test("у каждой ошибки сервера есть английский перевод", () => {
  const missing = [];
  for (const file of files(join(root, "src/app/api"))) {
    for (const [, text] of readFileSync(file, "utf8").matchAll(/error: "([^"]+)"/g)) {
      if (!cyrillic.test(text) || technical.some((t) => text.includes(t))) continue;
      if (serverError(text, "en") === text) missing.push(text);
    }
  }
  assert.deepEqual([...new Set(missing)], []);
});

test("переводы ошибок: по-русски без изменений, подстановки сохраняются", () => {
  assert.equal(serverError("Свободных мест нет", "ru"), "Свободных мест нет");
  assert.equal(serverError("Свободных мест нет", "en"), "No free seats");
  assert.equal(serverError("Некорректный @username: a b", "en"), "Invalid @username: a b");
  assert.equal(
    serverError("Этот участник платил за покупки или переводил деньги: Мясо. Сначала смените плательщика.", "en"),
    "This participant paid for purchases or sent money: Мясо. Change the payer first."
  );
  assert.equal(serverError("что-то новое", "en"), "что-то новое");
});

test("в английских переводах нет кириллицы", () => {
  const source = readFileSync(join(root, "src/lib/i18n.ts"), "utf8");
  const bad = [...source.matchAll(/en: "([^"]*)"/g)].map((m) => m[1]).filter((s) => cyrillic.test(s));
  assert.deepEqual(bad, []);
});
