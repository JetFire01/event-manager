import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { isParticipant } from "@/lib/event-access";
import { invitePayload } from "@/lib/invite-link";
import { getBotUsername, isTelegramConfigured } from "@/lib/telegram";

// Бот для этой тусовки: ссылка-приглашение (src/lib/invite-link.ts) и привязан ли общий чат.
// Видит любой участник. bot: null — бот не настроен или Telegram не ответил.
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ eventId: string }> }
) {
  const { eventId } = await params;
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }
  if (!(await isParticipant(eventId, user.userId))) {
    return NextResponse.json({ error: "Нет доступа к этому ивенту" }, { status: 403 });
  }
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { id: true, code: true, passwordHash: true, chatId: true },
  });
  if (!event) {
    return NextResponse.json({ error: "Ивент не найден" }, { status: 404 });
  }
  const chatLinked = !!event.chatId;
  if (!isTelegramConfigured()) {
    return NextResponse.json({ bot: null, inviteUrl: null, chatLinked });
  }
  try {
    const bot = await getBotUsername();
    const payload = invitePayload(event);
    return NextResponse.json({
      bot,
      inviteUrl: payload ? `https://t.me/${bot}?start=${payload}` : null,
      chatLinked,
    });
  } catch (err) {
    console.error("[telegram] getMe:", err);
    return NextResponse.json({ bot: null, inviteUrl: null, chatLinked });
  }
}
