// Telegram-бот на long polling. Запускается один раз из src/instrumentation.ts
// внутри того же процесса Next.js — отдельный сервис на Pi не нужен.

import { tg, TgUser, isTelegramConfigured } from "@/lib/telegram";
import { prisma } from "@/lib/db";
import { confirmTelegramLogin, cleanupExpiredLogins } from "@/lib/telegram-login";

interface TgMessage {
  message_id: number;
  from?: TgUser;
  chat: { id: number; type: string };
  text?: string;
}

interface TgCallbackQuery {
  id: string;
  from: TgUser;
  message?: TgMessage;
  data?: string;
}

interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: TgCallbackQuery;
}

const CONFIRM_PREFIX = "login:";
const POLL_TIMEOUT_S = 25;

const globalForBot = globalThis as unknown as { tgBotStarted?: boolean };

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function appUrlLine(): string {
  const url = process.env.APP_URL;
  return url ? `\n\nСайт: ${url}` : "";
}

async function handleStart(msg: TgMessage, payload: string) {
  const chatId = msg.chat.id;

  if (!payload) {
    await tg("sendMessage", {
      chat_id: chatId,
      text:
        "Привет! Я бот Tusovka. Чтобы войти, нажми «Войти через Telegram» на сайте — " +
        "я пришлю кнопку подтверждения." + appUrlLine(),
    });
    return;
  }

  const login = await prisma.telegramLogin.findUnique({ where: { id: payload } });
  if (!login || login.status !== "pending" || login.expiresAt < new Date()) {
    await tg("sendMessage", {
      chat_id: chatId,
      text: "Ссылка для входа устарела. Нажми «Войти через Telegram» на сайте ещё раз.",
    });
    return;
  }

  const action = login.linkUserId ? "привязать этот Telegram к аккаунту" : "войти";
  await tg("sendMessage", {
    chat_id: chatId,
    text:
      `Подтверди, что хочешь ${action} в Tusovka.\n\n` +
      "Нажимай, только если ты сам только что открыл эту ссылку на сайте.",
    reply_markup: {
      inline_keyboard: [
        [{ text: "✅ Подтвердить", callback_data: CONFIRM_PREFIX + payload }],
      ],
    },
  });
}

async function handleCallback(q: TgCallbackQuery) {
  if (!q.data?.startsWith(CONFIRM_PREFIX)) {
    await tg("answerCallbackQuery", { callback_query_id: q.id });
    return;
  }
  const token = q.data.slice(CONFIRM_PREFIX.length);
  const result = await confirmTelegramLogin(token, q.from);

  let text: string;
  if (result.ok) {
    text = result.linked
      ? `Готово! Telegram привязан к аккаунту «${result.nickname}». Возвращайся в браузер.`
      : `Готово, ${result.nickname}! Возвращайся в браузер — вход выполнен.`;
  } else if (result.reason === "telegram_taken") {
    text = "Этот Telegram уже привязан к другому аккаунту Tusovka.";
  } else if (result.reason === "already_used") {
    text = "Эта заявка уже использована.";
  } else {
    text = "Ссылка для входа устарела. Нажми «Войти через Telegram» на сайте ещё раз.";
  }

  await tg("answerCallbackQuery", { callback_query_id: q.id });
  if (q.message) {
    await tg("editMessageText", {
      chat_id: q.message.chat.id,
      message_id: q.message.message_id,
      text,
    }).catch(() => {});
  }
}

async function handleUpdate(u: TgUpdate) {
  if (u.message?.text && u.message.chat.type === "private") {
    const m = u.message.text.match(/^\/start(?:@\w+)?(?:\s+(\S+))?/);
    if (m) await handleStart(u.message, m[1] ?? "");
  } else if (u.callback_query) {
    await handleCallback(u.callback_query);
  }
}

async function pollLoop() {
  let offset = 0;
  let failures = 0;

  // Если раньше был выставлен webhook, getUpdates не работает.
  await tg("deleteWebhook").catch(() => {});

  for (;;) {
    try {
      const updates = await tg<TgUpdate[]>(
        "getUpdates",
        {
          offset,
          timeout: POLL_TIMEOUT_S,
          allowed_updates: ["message", "callback_query"],
        },
        // Telegram отвечает не позже POLL_TIMEOUT_S; дольше — соединение зависло.
        AbortSignal.timeout((POLL_TIMEOUT_S + 10) * 1000)
      );
      failures = 0;
      for (const u of updates) {
        offset = u.update_id + 1;
        try {
          await handleUpdate(u);
        } catch (err) {
          console.error("[telegram] update error:", err);
        }
      }
    } catch (err) {
      failures++;
      const code = (err as { code?: number }).code;
      if (code === 409) {
        console.error("[telegram] другой процесс уже опрашивает этого бота (409)");
      } else if (failures === 1 || failures % 20 === 0) {
        // У таймаута печатаем только сообщение: иначе в журнал уходит весь DOMException.
        const timedOut = err instanceof Error && err.name === "TimeoutError";
        console.error("[telegram] polling error:", timedOut ? err.message : err);
      }
      await sleep(Math.min(30_000, 1000 * 2 ** Math.min(failures, 5)));
    }
  }
}

export function startTelegramBot() {
  if (!isTelegramConfigured()) {
    console.log("[telegram] TELEGRAM_BOT_TOKEN не задан — бот не запущен");
    return;
  }
  // Защита от повторного запуска при hot reload в dev.
  if (globalForBot.tgBotStarted) return;
  globalForBot.tgBotStarted = true;

  cleanupExpiredLogins().catch(() => {});
  setInterval(() => cleanupExpiredLogins().catch(() => {}), 60 * 60 * 1000).unref();

  console.log("[telegram] бот запущен (long polling)");
  void pollLoop();
}
