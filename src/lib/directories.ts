// Справочники шаблонов транспорта, ночлега и активностей (главная → «Шаблоны»).
// Устроены как справочник блюд (`/api/dishes`): видят и меняют все вошедшие, названия
// уникальны внутри справочника без учёта регистра. Только для сервера.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { dishKey } from "@/lib/dishes";

export type DirectoryKind = "transport" | "lodging" | "activity";

export const SEATS_MAX = 999;
export const PRICE_MAX = 10_000_000;
const NAME_MIN = 2;

type Data = Record<string, string | number | null>;
type Cleaned = { data: Data } | { error: string };

// Общее у трёх моделей Prisma — ровно то, чем здесь пользуемся.
interface Delegate {
  findMany(args?: { select?: { id: true; name: true } }): Promise<({ id: string; name: string } & Data)[]>;
  findUnique(args: { where: { id: string } }): Promise<Data | null>;
  create(args: { data: Data }): Promise<Data>;
  update(args: { where: { id: string }; data: Data }): Promise<Data>;
  deleteMany(args: { where: { id: string } }): Promise<{ count: number }>;
}

function delegate(kind: DirectoryKind): Delegate {
  const models = {
    transport: prisma.transportTemplate,
    lodging: prisma.lodgingTemplate,
    activity: prisma.activityTemplate,
  };
  return models[kind] as unknown as Delegate;
}

const empty = (v: unknown) => v === undefined || v === null || v === "";

// Необязательный текст: пусто → null, не строка → ошибка.
function optionalText(v: unknown): string | null | undefined {
  if (empty(v)) return null;
  if (typeof v !== "string") return undefined;
  return v.trim() || null;
}

// Места: целое от 1 до SEATS_MAX; пусто → null.
function seats(v: unknown): number | null | undefined {
  if (empty(v)) return null;
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= SEATS_MAX ? v : undefined;
}

// Цена: число от 0, до копеек; пусто → null.
function price(v: unknown): number | null | undefined {
  if (empty(v)) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > PRICE_MAX) return undefined;
  return Math.round(v * 100) / 100;
}

const SEATS_ERROR = `Мест — целое число от 1 до ${SEATS_MAX}`;
const PRICE_ERROR = "Некорректная цена";
const TEXT_ERROR = "Примечания и описание должны быть текстом";

// Проверка всей записи (при правке — уже слитой с сохранённой).
export function cleanTemplate(kind: DirectoryKind, raw: Record<string, unknown>): Cleaned {
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (name.length < NAME_MIN) return { error: "Название должно содержать минимум 2 символа" };

  if (kind === "transport") {
    if (raw.kind !== "car" && raw.kind !== "other") return { error: "Неизвестный тип транспорта" };
    const notes = optionalText(raw.notes);
    if (notes === undefined) return { error: TEXT_ERROR };
    // У «Автобус, поезд…» мест нет — что бы ни прислали.
    if (raw.kind === "other") return { data: { kind: "other", name, seats: null, notes } };
    const s = seats(raw.seats);
    if (s === undefined) return { error: SEATS_ERROR };
    if (s === null) return { error: "Укажите количество мест" };
    return { data: { kind: "car", name, seats: s, notes } };
  }

  if (kind === "lodging") {
    const s = seats(raw.seats);
    if (s === undefined) return { error: SEATS_ERROR };
    if (s === null) return { error: "Укажите количество мест" };
    const p = price(raw.price);
    if (p === undefined) return { error: PRICE_ERROR };
    const notes = optionalText(raw.notes);
    if (notes === undefined) return { error: TEXT_ERROR };
    return { data: { name, seats: s, price: p, notes } };
  }

  const s = seats(raw.seats);
  if (s === undefined) return { error: SEATS_ERROR };
  const p = price(raw.price);
  if (p === undefined) return { error: PRICE_ERROR };
  const description = optionalText(raw.description);
  if (description === undefined) return { error: TEXT_ERROR };
  return { data: { name, description, seats: s, price: p } };
}

const FIELDS: Record<DirectoryKind, string[]> = {
  transport: ["kind", "name", "seats", "notes"],
  lodging: ["name", "seats", "price", "notes"],
  activity: ["name", "description", "seats", "price"],
};

const DUPLICATE = "Шаблон с таким названием уже есть";
const NOT_FOUND = "Шаблон не найден";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status });

async function isDuplicate(kind: DirectoryKind, name: string, exceptId?: string) {
  const key = dishKey(name);
  const rows = await delegate(kind).findMany({ select: { id: true, name: true } });
  return rows.some((r) => r.id !== exceptId && dishKey(r.name) === key);
}

async function readBody(request: NextRequest): Promise<Record<string, unknown> | null> {
  const body = await request.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? body : null;
}

export async function listTemplates(kind: DirectoryKind) {
  if (!(await getCurrentUser())) return json({ error: "Не авторизован" }, 401);
  const rows = await delegate(kind).findMany();
  // Сортируем здесь: SQLite сравнивает кириллицу побайтно.
  rows.sort((a, b) => a.name.localeCompare(b.name, "ru", { sensitivity: "base" }));
  return json(rows);
}

export async function createTemplate(kind: DirectoryKind, request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Не авторизован" }, 401);
  const body = await readBody(request);
  if (!body) return json({ error: "Нет данных" }, 400);
  const cleaned = cleanTemplate(kind, { kind: "car", ...body });
  if ("error" in cleaned) return json({ error: cleaned.error }, 400);
  if (await isDuplicate(kind, String(cleaned.data.name))) return json({ error: DUPLICATE }, 409);
  const row = await delegate(kind).create({ data: { ...cleaned.data, createdBy: user.userId } });
  return json(row, 201);
}

// Правка частичная: присланные поля накладываются на сохранённые и проверяются вместе.
export async function updateTemplate(kind: DirectoryKind, id: string, request: NextRequest) {
  if (!(await getCurrentUser())) return json({ error: "Не авторизован" }, 401);
  const body = await readBody(request);
  if (!body) return json({ error: "Нет данных" }, 400);
  const existing = await delegate(kind).findUnique({ where: { id } });
  if (!existing) return json({ error: NOT_FOUND }, 404);
  const merged: Record<string, unknown> = {};
  for (const field of FIELDS[kind]) merged[field] = field in body ? body[field] : existing[field];
  const cleaned = cleanTemplate(kind, merged);
  if ("error" in cleaned) return json({ error: cleaned.error }, 400);
  if (await isDuplicate(kind, String(cleaned.data.name), id)) return json({ error: DUPLICATE }, 409);
  return json(await delegate(kind).update({ where: { id }, data: cleaned.data }));
}

export async function deleteTemplate(kind: DirectoryKind, id: string) {
  if (!(await getCurrentUser())) return json({ error: "Не авторизован" }, 401);
  const { count } = await delegate(kind).deleteMany({ where: { id } });
  if (count === 0) return json({ error: NOT_FOUND }, 404);
  return json({ ok: true });
}
