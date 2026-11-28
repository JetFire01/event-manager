import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { isAdminTelegramId } from "@/lib/admin";

export async function GET() {
  const session = await getCurrentUser();
  if (!session) {
    return NextResponse.json({ user: null });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, nickname: true, telegramUsername: true, telegramId: true },
  });
  if (!user) {
    return NextResponse.json({ user: null });
  }

  return NextResponse.json({
    user: {
      userId: user.id,
      nickname: user.nickname,
      telegramLinked: !!user.telegramId,
      telegramUsername: user.telegramUsername,
      isAdmin: isAdminTelegramId(user.telegramId),
    },
  });
}
