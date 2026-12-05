// Telegram-бот на long polling. Запускается один раз из src/instrumentation.ts
// внутри того же процесса Next.js — отдельный сервис на Pi не нужен.

import { tg, TgUser, getBotUsername, isTelegramConfigured } from "@/lib/telegram";
import { prisma } from "@/lib/db";
import { confirmTelegramLogin, cleanupExpiredLogins, ensureTelegramUser } from "@/lib/telegram-login";
import { inviteSignatureValid, parseInvitePayload } from "@/lib/invite-link";
import { rateLimit } from "@/lib/rate-limit";
import { PACK_PREFIX, handlePackCallback, sendThings } from "@/lib/bot-things";
import {
  type ChatMemberUpdate,
  handleLink,
  handleMembership,
  handleMigration,
  handleSummary,
  handleUnlink,
} from "@/lib/bot-chat";

interface TgMessage {
  message_id: number;
  from?: TgUser;
  chat: { id: number; type: string };
  text?: string;
  migrate_to_chat_id?: number;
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
  my_chat_member?: ChatMemberUpdate;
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

function eventUrl(eventId: string, section = ""): string {
  const url = process.env.APP_URL?.replace(/\/$/, "");
  return url ? `\n${url}/event/${eventId}${section}` : "";
}

// Команда «/name аргументы» или «/name@бот аргументы»; команды другим ботам — null.
async function parseCommand(text: string): Promise<{ name: string; args: string } | null> {
  const m = /^\/([\p{L}\d_]+)(?:@([A-Za-z0-9_]+))?(?:\s+([\s\S]*))?$/u.exec(text.trim());
  if (!m) return null;
  if (m[2]) {
    const bot = await getBotUsername().catch(() => null);
    if (bot && m[2].toLowerCase() !== bot.toLowerCase()) return null;
  }
  return { name: m[1].toLowerCase(), args: (m[3] ?? "").trim() };
}

// Ссылка-приглашение t.me/<бот>?start=join_<номер>_<подпись>: сразу в тусовку, без пароля.
async function handleJoin(msg: TgMessage, from: TgUser, payload: string) {
  const say = (text: string) => tg("sendMessage", { chat_id: msg.chat.id, text });
  const invite = parseInvitePayload(payload);
  if (!rateLimit(`botjoin:${from.id}`, 15, 15 * 60 * 1000)) {
    await say("Слишком много попыток, попробуй через 15 минут.");
    return;
  }
  const event =
    invite &&
    (await prisma.event.findUnique({
      where: { code: invite.code },
      select: { id: true, code: true, title: true, passwordHash: true },
    }));
  if (!invite || !event || !inviteSignatureValid(event, invite.signature)) {
    await say(
      "Ссылка-приглашение не работает: возможно, организатор сменил пароль тусовки. " +
        "Попроси новую ссылку или войди на сайте по номеру тусовки." + appUrlLine()
    );
    return;
  }
  const user = await ensureTelegramUser(from);
  const existing = await prisma.participant.findUnique({
    where: { eventId_userId: { eventId: event.id, userId: user.id } },
    select: { id: true },
  });
  if (existing) {
    await say(`Ты уже в тусовке «${event.title}».${eventUrl(event.id)}`);
    return;
  }
  await prisma.participant.create({ data: { eventId: event.id, userId: user.id, attending: "yes" } });
  await say(
    `Готово! Ты в тусовке «${event.title}». Чтобы войти на сайт, нажми там «Войти через Telegram». ` +
      `Ответь на опросник — так все узнают, когда ты едешь и что берёшь.${eventUrl(event.id, "/survey")}`
  );
}

async function handleStart(msg: TgMessage, payload: string) {
  const chatId = msg.chat.id;

  if (!payload) {
    await tg("sendMessage", {
      chat_id: chatId,
      text:
        "Привет! Я бот Tusovka. Чтобы войти, нажми «Войти через Telegram» на сайте — " +
        "я пришлю кнопку подтверждения. Команда /things — что тебе взять с собой." + appUrlLine(),
    });
    return;
  }
  if (msg.from && parseInvitePayload(payload)) {
    await handleJoin(msg, msg.from, payload);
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
  if (q.data?.startsWith(PACK_PREFIX)) {
    await handlePackCallback(q);
    return;
  }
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

async function handlePrivate(msg: TgMessage) {
  const text = msg.text ?? "";
  const cmd = await parseCommand(text);
  if (cmd?.name === "start") {
    await handleStart(msg, cmd.args.split(/\s+/)[0] ?? "");
  } else if (msg.from && (cmd?.name === "things" || cmd?.name === "мои_вещи" || /^мои\s+вещи$/iu.test(text.trim()))) {
    await sendThings(msg.chat.id, msg.from);
  }
}

async function handleGroup(msg: TgMessage) {
  if (msg.migrate_to_chat_id) {
    await handleMigration(msg.chat.id, msg.migrate_to_chat_id);
    return;
  }
  const cmd = msg.text ? await parseCommand(msg.text) : null;
  if (cmd?.name === "link") await handleLink(msg.chat.id, msg.from, cmd.args);
  else if (cmd?.name === "unlink") await handleUnlink(msg.chat.id, msg.from, cmd.args);
  else if (cmd?.name === "summary") await handleSummary(msg.chat.id);
}

async function handleUpdate(u: TgUpdate) {
  const msg = u.message;
  if (msg?.chat.type === "private") {
    if (msg.text) await handlePrivate(msg);
  } else if (msg && (msg.chat.type === "group" || msg.chat.type === "supergroup")) {
    await handleGroup(msg);
  } else if (u.callback_query) {
    await handleCallback(u.callback_query);
  } else if (u.my_chat_member) {
    await handleMembership(u.my_chat_member);
  }
}

// Подсказки команд в меню Telegram. Только на настоящем сервере: dev-сервер работает
// с тем же ботом и менял бы меню раньше выкладки.
async function setCommands() {
  if (process.env.NODE_ENV !== "production") return;
  await tg("setMyCommands", {
    scope: { type: "all_private_chats" },
    commands: [{ command: "things", description: "Что мне взять" }],
  });
  await tg("setMyCommands", {
    scope: { type: "all_group_chats" },
    commands: [
      { command: "summary", description: "Сводка по тусовке" },
      { command: "link", description: "Подключить тусовку: /link <номер>" },
      { command: "unlink", description: "Отключить тусовку от чата" },
    ],
  });
}

async function pollLoop() {
  let offset = 0;
  let failures = 0;

  // Если раньше был выставлен webhook, getUpdates не работает.
  await tg("deleteWebhook").catch(() => {});
  await setCommands().catch((err) => console.error("[telegram] setMyCommands:", err));

  for (;;) {
    try {
      const updates = await tg<TgUpdate[]>(
        "getUpdates",
        {
          offset,
          timeout: POLL_TIMEOUT_S,
          allowed_updates: ["message", "callback_query", "my_chat_member"],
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
