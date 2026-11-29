// Минимальный клиент Telegram Bot API на fetch — без внешних зависимостей.

// Переопределяется только для тестов (мок Telegram API).
const API_BASE = process.env.TELEGRAM_API_BASE || "https://api.telegram.org";

export function getBotToken(): string | null {
  return process.env.TELEGRAM_BOT_TOKEN || null;
}

export function isTelegramConfigured(): boolean {
  return !!getBotToken();
}

// Без таймаута зависшее соединение держит запрос около 5 минут.
const DEFAULT_TIMEOUT_MS = 15_000;
const UPLOAD_TIMEOUT_MS = 120_000;

async function call<T>(method: string, init: RequestInit): Promise<T> {
  const token = getBotToken();
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN не задан");

  const res = await fetch(`${API_BASE}/bot${token}/${method}`, {
    method: "POST",
    ...init,
  });
  const data = (await res.json()) as {
    ok: boolean;
    result?: T;
    description?: string;
    error_code?: number;
  };
  if (!data.ok) {
    const err = new Error(`Telegram ${method}: ${data.description ?? res.status}`);
    (err as Error & { code?: number }).code = data.error_code;
    throw err;
  }
  return data.result as T;
}

export async function tg<T = unknown>(
  method: string,
  params: Record<string, unknown> = {},
  signal?: AbortSignal
): Promise<T> {
  return call<T>(method, {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
    signal: signal ?? AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
  });
}

// Отправка файла (multipart/form-data). Лимит Telegram для ботов — 50 МБ.
export async function tgUpload<T = unknown>(
  method: string,
  params: Record<string, string>,
  field: string,
  file: Blob,
  filename: string
): Promise<T> {
  const body = new FormData();
  for (const [key, value] of Object.entries(params)) body.set(key, value);
  body.set(field, file, filename);
  return call<T>(method, { body, signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS) });
}

// Имя бота нужно для ссылки t.me/<bot>?start=...; узнаём его один раз через getMe.
const globalForBot = globalThis as unknown as { tgBotUsername?: string };

export async function getBotUsername(): Promise<string> {
  if (process.env.TELEGRAM_BOT_USERNAME) {
    return process.env.TELEGRAM_BOT_USERNAME.replace(/^@/, "");
  }
  if (!globalForBot.tgBotUsername) {
    const me = await tg<{ username: string }>("getMe");
    globalForBot.tgBotUsername = me.username;
  }
  return globalForBot.tgBotUsername;
}

export interface TgUser {
  id: number;
  is_bot: boolean;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export function tgDisplayName(u: TgUser): string {
  const name = [u.first_name, u.last_name].filter(Boolean).join(" ").trim();
  return (name || u.username || `user${u.id}`).slice(0, 50);
}
