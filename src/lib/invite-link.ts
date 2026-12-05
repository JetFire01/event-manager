// Ссылка-приглашение через бота: t.me/<бот>?start=join_<номер>_<подпись>.
// Друг открывает её в Telegram и сразу попадает в тусовку — без номера и пароля.
// Подпись (HMAC от секрета сессий) подобрать нельзя; в неё входит хеш пароля,
// поэтому после смены пароля (или доступа) старые ссылки перестают работать.
import { createHmac, timingSafeEqual } from "node:crypto";

const SIGNATURE_LENGTH = 16;
const PAYLOAD = /^join_(\d{6})_([A-Za-z0-9_-]{16})$/;

// Тот же секрет, что у сессий (src/lib/auth.ts).
function secret(): string {
  const value = process.env.JWT_SECRET;
  if (!value && process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET must be set in production");
  }
  return value || "tusovka-dev-only-secret";
}

interface InviteEvent {
  id: string;
  code: string | null;
  passwordHash: string | null;
}

function signature(event: InviteEvent): string {
  return createHmac("sha256", secret())
    .update(`invite:${event.id}:${event.passwordHash ?? ""}`)
    .digest("base64url")
    .slice(0, SIGNATURE_LENGTH);
}

// Параметр start (Telegram разрешает до 64 символов [A-Za-z0-9_-]). null — у тусовки нет номера.
export function invitePayload(event: InviteEvent): string | null {
  return event.code ? `join_${event.code}_${signature(event)}` : null;
}

export function parseInvitePayload(payload: string): { code: string; signature: string } | null {
  const match = PAYLOAD.exec(payload);
  return match ? { code: match[1], signature: match[2] } : null;
}

export function inviteSignatureValid(event: InviteEvent, given: string): boolean {
  const expected = Buffer.from(signature(event));
  const actual = Buffer.from(given);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
