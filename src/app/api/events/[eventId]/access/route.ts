import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { hashPassword, rejectIfArchived, validatePassword } from "@/lib/event-access";

// Настройки доступа к ивенту: сделать открытым или задать/сменить пароль.
// Body: { open: true } | { password: "..." }. Только создатель ивента.
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ eventId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }
  const { eventId } = await params;

  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { createdBy: true },
  });
  if (!event) {
    return NextResponse.json({ error: "Ивент не найден" }, { status: 404 });
  }
  if (event.createdBy !== user.userId) {
    return NextResponse.json(
      { error: "Менять доступ может только создатель ивента" },
      { status: 403 }
    );
  }
  const archived = await rejectIfArchived(eventId);
  if (archived) return archived;

  const body = await request.json().catch(() => ({}));
  let passwordHash: string | null;
  if (body?.open === true) {
    passwordHash = null;
  } else {
    const err = validatePassword(body?.password);
    if (err) {
      return NextResponse.json({ error: err }, { status: 400 });
    }
    passwordHash = await hashPassword(body.password);
  }

  await prisma.event.update({ where: { id: eventId }, data: { passwordHash } });
  return NextResponse.json({ hasPassword: !!passwordHash });
}
