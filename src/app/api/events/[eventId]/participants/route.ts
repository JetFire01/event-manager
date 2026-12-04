import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { removeParticipant } from "@/lib/participants";
import { rejectIfArchived } from "@/lib/event-access";

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ eventId: string }> }
) {
  const { eventId } = await params;
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }

  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { id: true, createdBy: true },
  });
  if (!event) {
    return NextResponse.json({ error: "Ивент не найден" }, { status: 404 });
  }

  const existing = await prisma.participant.findUnique({
    where: {
      eventId_userId: { eventId, userId: user.userId },
    },
  });

  if (existing) {
    return NextResponse.json(existing);
  }

  // Новых участников добавляет только /api/events/join (по номеру и паролю).
  // Здесь — лишь создатель, если его почему-то нет среди участников.
  if (event.createdBy !== user.userId) {
    return NextResponse.json(
      { error: "Присоединитесь к ивенту по его номеру" },
      { status: 403 }
    );
  }

  const participant = await prisma.participant.create({
    data: {
      eventId,
      userId: user.userId,
      attending: "yes",
    },
  });

  return NextResponse.json(participant, { status: 201 });
}

// Убрать участника (раздел «Участники»). Только организатор; самого организатора и тех,
// кто за что-то платил, убрать нельзя.
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ eventId: string }> }
) {
  const { eventId } = await params;
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { createdBy: true },
  });
  if (!event) {
    return NextResponse.json({ error: "Ивент не найден" }, { status: 404 });
  }
  if (event.createdBy !== user.userId) {
    return NextResponse.json({ error: "Убирать участников может только организатор" }, { status: 403 });
  }
  const archived = await rejectIfArchived(eventId);
  if (archived) return archived;

  const userId = request.nextUrl.searchParams.get("userId") ?? "";
  const result = await removeParticipant(eventId, userId);
  if (result.ok) return NextResponse.json({ ok: true });
  if (result.reason === "not_found") {
    return NextResponse.json({ error: "Участник не найден" }, { status: 404 });
  }
  if (result.reason === "creator") {
    return NextResponse.json({ error: "Организатора убрать нельзя" }, { status: 400 });
  }
  const what = result.items.length ? `: ${result.items.join(", ")}` : "";
  return NextResponse.json(
    {
      error: `Этот участник платил за покупки или переводил деньги${what}. Сначала смените плательщика.`,
      items: result.items,
    },
    { status: 409 }
  );
}
