import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { normalizeCode, verifyPassword } from "@/lib/event-access";

// «Присоединиться к тусовке»: номер ивента + пароль, если он задан.
export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }

  // Номер из 6 цифр и короткие пароли можно перебирать — ограничиваем попытки.
  if (!rateLimit(`join:${user.userId}`, 15, 15 * 60 * 1000)) {
    return NextResponse.json(
      { error: "Слишком много попыток, попробуйте через 15 минут" },
      { status: 429 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const code = normalizeCode(body?.code);
  if (!code) {
    return NextResponse.json({ error: "Номер тусовки — 6 цифр" }, { status: 400 });
  }

  const event = await prisma.event.findUnique({
    where: { code },
    select: { id: true, title: true, passwordHash: true },
  });
  if (!event) {
    return NextResponse.json(
      { error: "Тусовка с таким номером не найдена" },
      { status: 404 }
    );
  }

  const existing = await prisma.participant.findUnique({
    where: { eventId_userId: { eventId: event.id, userId: user.userId } },
    select: { id: true },
  });
  if (existing) {
    return NextResponse.json({ eventId: event.id, title: event.title, alreadyMember: true });
  }

  if (event.passwordHash) {
    const password = body?.password;
    if (typeof password !== "string" || password === "") {
      return NextResponse.json(
        { passwordRequired: true, title: event.title },
        { status: 401 }
      );
    }
    if (!(await verifyPassword(password, event.passwordHash))) {
      return NextResponse.json(
        { passwordRequired: true, title: event.title, error: "Неверный пароль" },
        { status: 403 }
      );
    }
  }

  await prisma.participant.create({
    data: { eventId: event.id, userId: user.userId, attending: "yes" },
  });
  return NextResponse.json({ eventId: event.id, title: event.title }, { status: 201 });
}
