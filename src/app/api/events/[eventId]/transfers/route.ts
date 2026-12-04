import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { isParticipant } from "@/lib/event-access";
import { touchEvent } from "@/lib/activity";

// «Я перевёл» в разделе «Деньги»: перевод всегда от текущего пользователя и учитывается
// в расчёте (src/lib/settlement.ts).
export async function POST(
  request: NextRequest,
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

  const body = await request.json().catch(() => ({}));
  const amount = typeof body.amount === "number" ? Math.round(body.amount * 100) / 100 : NaN;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
    return NextResponse.json({ error: "Некорректная сумма" }, { status: 400 });
  }
  const toUserId = typeof body.toUserId === "string" ? body.toUserId : "";
  if (!toUserId || toUserId === user.userId || !(await isParticipant(eventId, toUserId))) {
    return NextResponse.json({ error: "Получатель не участвует в тусовке" }, { status: 400 });
  }

  const [transfer] = await prisma.$transaction([
    prisma.transfer.create({ data: { eventId, fromUserId: user.userId, toUserId, amount } }),
    touchEvent(eventId),
  ]);
  return NextResponse.json(transfer, { status: 201 });
}

// Отменить отметку о переводе может отправитель, получатель или организатор.
export async function DELETE(
  request: NextRequest,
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

  const transferId = new URL(request.url).searchParams.get("transferId") ?? "";
  const transfer = await prisma.transfer.findUnique({
    where: { id: transferId },
    select: { eventId: true, fromUserId: true, toUserId: true, event: { select: { createdBy: true } } },
  });
  if (!transfer || transfer.eventId !== eventId) {
    return NextResponse.json({ error: "Перевод не найден" }, { status: 404 });
  }
  if (![transfer.fromUserId, transfer.toUserId, transfer.event.createdBy].includes(user.userId)) {
    return NextResponse.json({ error: "Нет доступа" }, { status: 403 });
  }

  await prisma.$transaction([prisma.transfer.delete({ where: { id: transferId } }), touchEvent(eventId)]);
  return NextResponse.json({ ok: true });
}
