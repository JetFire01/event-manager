import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { getBotUsername, isTelegramConfigured } from "@/lib/telegram";
import {
  newLoginToken,
  isValidSecret,
  hashSecret,
  TG_LOGIN_TTL_MS,
} from "@/lib/telegram-login";

// Создаёт заявку на вход (или привязку) и отдаёт ссылку на бота.
export async function POST(request: NextRequest) {
  if (!isTelegramConfigured()) {
    return NextResponse.json(
      { error: "Вход через Telegram не настроен на сервере" },
      { status: 503 }
    );
  }

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!rateLimit(`tg-start:${ip}`, 20, 15 * 60 * 1000)) {
    return NextResponse.json(
      { error: "Слишком много попыток, попробуйте позже" },
      { status: 429 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const mode = body?.mode === "link" ? "link" : "login";
  const secret = body?.secret;
  if (!isValidSecret(secret)) {
    return NextResponse.json({ error: "Некорректный запрос" }, { status: 400 });
  }

  let linkUserId: string | null = null;
  if (mode === "link") {
    const current = await getCurrentUser();
    if (!current) {
      return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
    }
    linkUserId = current.userId;
  }

  let botUsername: string;
  try {
    botUsername = await getBotUsername();
  } catch (err) {
    console.error("[telegram] getMe failed:", err);
    return NextResponse.json(
      { error: "Не удалось связаться с Telegram" },
      { status: 502 }
    );
  }

  const token = newLoginToken();
  await prisma.telegramLogin.create({
    data: {
      id: token,
      linkUserId,
      secretHash: hashSecret(secret),
      expiresAt: new Date(Date.now() + TG_LOGIN_TTL_MS),
    },
  });

  return NextResponse.json({
    token,
    url: `https://t.me/${botUsername}?start=${token}`,
    expiresInMs: TG_LOGIN_TTL_MS,
  });
}
