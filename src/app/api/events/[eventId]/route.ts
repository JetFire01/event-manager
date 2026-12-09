import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { isParticipant, rejectIfArchived } from "@/lib/event-access";
import { eventLastActivity } from "@/lib/activity";
import { ITEM_ORDER } from "@/lib/event-load";
import { isCurrency } from "@/lib/currency";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ eventId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }
  const { eventId } = await params;
  if (!(await isParticipant(eventId, user.userId))) {
    return NextResponse.json({ error: "Нет доступа к этому ивенту" }, { status: 403 });
  }

  // Строго до чтения данных: изменение, не попавшее в ответ, страница заметит при опросе.
  const activity = await eventLastActivity(eventId);
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    omit: { chatId: true }, // общий чат в Telegram — служебное, наружу не отдаём
    include: {
      blocks: {
        orderBy: { sortOrder: "asc" },
        include: {
          items: {
            orderBy: ITEM_ORDER,
            include: {
              claims: {
                include: { user: { select: { id: true, nickname: true } } },
              },
            },
          },
        },
      },
      participants: {
        include: {
          user: { select: { id: true, nickname: true, telegramUsername: true } },
          surveyResponses: true,
        },
      },
      purchases: {
        include: {
          buyer: { select: { id: true, nickname: true } },
        },
        orderBy: { createdAt: "desc" },
      },
      invites: { select: { telegramUsername: true }, orderBy: { createdAt: "asc" } },
      transfers: {
        select: { id: true, fromUserId: true, toUserId: true, amount: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!event || !activity) {
    return NextResponse.json({ error: "Ивент не найден" }, { status: 404 });
  }

  const { passwordHash, ...rest } = event;
  return NextResponse.json({
    ...rest,
    hasPassword: !!passwordHash,
    lastActivity: activity.updatedAt,
  });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ eventId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }
  const { eventId } = await params;

  const participant = await prisma.participant.findUnique({
    where: { eventId_userId: { eventId, userId: user.userId } },
  });
  if (!participant) {
    return NextResponse.json(
      { error: "Изменять ивент могут только его участники" },
      { status: 403 }
    );
  }

  const body = await request.json();

  // Вернуть из архива может только организатор; после этого тусовка сама туда не уходит.
  if (body.archived === false) {
    const current = await prisma.event.findUnique({ where: { id: eventId }, select: { createdBy: true } });
    if (current?.createdBy !== user.userId) {
      return NextResponse.json({ error: "Вернуть из архива может только организатор" }, { status: 403 });
    }
    await prisma.event.update({ where: { id: eventId }, data: { archivedAt: null, keepActive: true } });
    return NextResponse.json({ ok: true });
  }
  const archived = await rejectIfArchived(eventId);
  if (archived) return archived;

  // Валюту меняет только организатор; суммы не пересчитываются.
  if (body.currency !== undefined) {
    if (!isCurrency(body.currency)) {
      return NextResponse.json({ error: "Валюта — BYN, USD или CHF" }, { status: 400 });
    }
    const current = await prisma.event.findUnique({ where: { id: eventId }, select: { createdBy: true } });
    if (current?.createdBy !== user.userId) {
      return NextResponse.json({ error: "Менять валюту может только организатор" }, { status: 403 });
    }
  }

  if (body.numDays !== undefined) {
    const n = Number(body.numDays);
    if (!Number.isInteger(n) || n < 1 || n > 60) {
      return NextResponse.json(
        { error: "numDays должен быть целым числом от 1 до 60" },
        { status: 400 }
      );
    }
    body.numDays = n;
  }

  const event = await prisma.event.update({
    where: { id: eventId },
    omit: { chatId: true },
    data: {
      ...(body.title && { title: body.title.trim() }),
      ...(body.description !== undefined && {
        description: body.description?.trim() || null,
      }),
      ...(body.startDate !== undefined && { startDate: body.startDate }),
      ...(body.endDate !== undefined && { endDate: body.endDate }),
      ...(body.numDays !== undefined && { numDays: body.numDays }),
      ...(body.currency !== undefined && { currency: body.currency }),
    },
  });

  const { passwordHash, ...rest } = event;
  return NextResponse.json({ ...rest, hasPassword: !!passwordHash });
}

export async function DELETE(
  _request: NextRequest,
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
      { error: "Удалить ивент может только его создатель" },
      { status: 403 }
    );
  }

  await prisma.event.delete({ where: { id: eventId } });
  return NextResponse.json({ ok: true });
}
