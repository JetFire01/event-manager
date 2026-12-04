import { NextResponse } from "next/server";
import { randomBytes, randomInt, scrypt, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { prisma } from "@/lib/db";

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number
) => Promise<Buffer>;

// ---------- Номер ивента ----------

export function normalizeCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const digits = input.replace(/\D/g, "");
  return /^\d{6}$/.test(digits) ? digits : null;
}

function randomCode(): string {
  // 100000–999999: без ведущего нуля, чтобы номер не «терялся» при вводе.
  return String(randomInt(100_000, 1_000_000));
}

export async function generateUniqueCode(): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const code = randomCode();
    const taken = await prisma.event.findUnique({ where: { code }, select: { id: true } });
    if (!taken) return code;
  }
  throw new Error("Не удалось подобрать свободный номер ивента");
}

// Выдаёт номера ивентам, созданным до появления номеров. Идемпотентно.
export async function backfillEventCodes() {
  const events = await prisma.event.findMany({
    where: { code: null },
    select: { id: true },
  });
  for (const e of events) {
    await prisma.event.update({
      where: { id: e.id },
      data: { code: await generateUniqueCode() },
    });
  }
  if (events.length) {
    console.log(`[events] выданы номера ${events.length} ивентам`);
  }
}

// ---------- Пароль ивента ----------

export const PASSWORD_MIN = 4;
export const PASSWORD_MAX = 100;

export function validatePassword(password: unknown): string | null {
  if (typeof password !== "string") return "Пароль должен быть строкой";
  if (password.length < PASSWORD_MIN) return `Пароль — минимум ${PASSWORD_MIN} символа`;
  if (password.length > PASSWORD_MAX) return "Пароль слишком длинный";
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 32);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, saltHex, hashHex] = stored.split("$");
  if (algo !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scryptAsync(password, Buffer.from(saltHex, "hex"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// ---------- Участие ----------

export async function isParticipant(eventId: string, userId: string): Promise<boolean> {
  const p = await prisma.participant.findUnique({
    where: { eventId_userId: { eventId, userId } },
    select: { id: true },
  });
  return !!p;
}

// Тусовка в архиве — только чтение (кроме переводов). Возвращает готовый ответ 409.
export const ARCHIVED_ERROR = "Тусовка в архиве — изменить ничего нельзя";

export async function rejectIfArchived(eventId: string): Promise<NextResponse | null> {
  const event = await prisma.event.findUnique({ where: { id: eventId }, select: { archivedAt: true } });
  return event?.archivedAt ? NextResponse.json({ error: ARCHIVED_ERROR, archived: true }, { status: 409 }) : null;
}
