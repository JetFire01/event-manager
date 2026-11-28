import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { normalizeUsername } from "@/lib/invites";

// Есть ли в Tusovka человек с таким @username (для подсказки при добавлении участников).
export async function GET(request: NextRequest) {
  if (!(await getCurrentUser())) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }
  const username = normalizeUsername(new URL(request.url).searchParams.get("username"));
  if (!username) {
    return NextResponse.json({ error: "Некорректный @username" }, { status: 400 });
  }
  const user = await prisma.user.findFirst({
    where: { telegramUsername: username },
    select: { nickname: true },
  });
  return NextResponse.json({ username, exists: !!user, nickname: user?.nickname ?? null });
}
