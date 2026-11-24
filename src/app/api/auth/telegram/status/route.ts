import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { createToken, AUTH_COOKIE, authCookieOptions } from "@/lib/auth";
import { isValidSecret, secretMatches } from "@/lib/telegram-login";

// Браузер опрашивает этот эндпоинт, пока пользователь подтверждает вход в боте.
// Тело: { token, secret } — token из ответа /start, secret сгенерирован браузером.
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const { token, secret } = body ?? {};
  if (typeof token !== "string" || !isValidSecret(secret)) {
    return NextResponse.json({ status: "expired" });
  }

  const login = await prisma.telegramLogin.findUnique({ where: { id: token } });
  if (!login || !secretMatches(secret, login.secretHash) || login.expiresAt < new Date()) {
    return NextResponse.json({ status: "expired" });
  }
  if (login.status === "failed") {
    return NextResponse.json({ status: "failed", error: login.error });
  }
  if (login.status !== "confirmed" || !login.userId) {
    return NextResponse.json({ status: login.status === "used" ? "expired" : "pending" });
  }

  // Атомарно помечаем заявку использованной, чтобы сессию нельзя было забрать дважды.
  const claimed = await prisma.telegramLogin.updateMany({
    where: { id: token, status: "confirmed" },
    data: { status: "used" },
  });
  if (claimed.count !== 1) {
    return NextResponse.json({ status: "expired" });
  }

  const user = await prisma.user.findUnique({
    where: { id: login.userId },
    select: { id: true, nickname: true },
  });
  if (!user) {
    return NextResponse.json({ status: "expired" });
  }

  const response = NextResponse.json({
    status: "ok",
    user: { userId: user.id, nickname: user.nickname },
  });
  response.cookies.set(AUTH_COOKIE, await createToken(user.id), authCookieOptions);
  return response;
}
