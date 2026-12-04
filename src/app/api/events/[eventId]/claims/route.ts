import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { touchEvent } from "@/lib/activity";
import { getCurrentUser } from "@/lib/auth";
import { isParticipant, rejectIfArchived } from "@/lib/event-access";
import { claimLimit } from "@/lib/seats";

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
  const archived = await rejectIfArchived(eventId);
  if (archived) return archived;

  const body = await request.json();
  const { blockItemId, claimType, data } = body;

  if (typeof blockItemId !== "string" || typeof claimType !== "string") {
    return NextResponse.json(
      { error: "blockItemId и claimType обязательны" },
      { status: 400 }
    );
  }

  const blockItem = await prisma.blockItem.findUnique({
    where: { id: blockItemId },
    select: { data: true, block: { select: { eventId: true, type: true } } },
  });
  if (!blockItem || blockItem.block.eventId !== eventId) {
    return NextResponse.json({ error: "Позиция не найдена" }, { status: 404 });
  }

  const limit = claimLimit(blockItem.block.type, claimType, JSON.parse(blockItem.data));

  // Подсчёт мест и запись — в одной транзакции, иначе двое разом займут последнее место.
  const claim = await prisma.$transaction(async (tx) => {
    if (limit !== null) {
      const others = await tx.claim.count({
        where: { blockItemId, claimType, userId: { not: user.userId } },
      });
      if (others >= limit) return null;
    }
    return tx.claim.upsert({
      where: {
        blockItemId_userId_claimType: {
          blockItemId,
          userId: user.userId,
          claimType,
        },
      },
      create: {
        blockItemId,
        userId: user.userId,
        claimType,
        data: data ? JSON.stringify(data) : "{}",
      },
      update: {
        data: data ? JSON.stringify(data) : "{}",
      },
    });
  });
  if (!claim) {
    return NextResponse.json({ error: "Свободных мест нет" }, { status: 409 });
  }

  return NextResponse.json(claim);
}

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
  const archived = await rejectIfArchived(eventId);
  if (archived) return archived;

  const { searchParams } = new URL(request.url);
  const claimId = searchParams.get("claimId");

  if (!claimId) {
    return NextResponse.json({ error: "claimId обязателен" }, { status: 400 });
  }

  const claim = await prisma.claim.findUnique({
    where: { id: claimId },
    select: {
      userId: true,
      blockItem: {
        select: { block: { select: { eventId: true, event: { select: { createdBy: true } } } } },
      },
    },
  });
  if (!claim || claim.blockItem.block.eventId !== eventId) {
    return NextResponse.json({ error: "Заявка не найдена" }, { status: 404 });
  }
  const isOwner = claim.userId === user.userId;
  const isEventCreator = claim.blockItem.block.event.createdBy === user.userId;
  if (!isOwner && !isEventCreator) {
    return NextResponse.json({ error: "Нет доступа" }, { status: 403 });
  }

  await prisma.$transaction([
    prisma.claim.delete({ where: { id: claimId } }),
    touchEvent(eventId),
  ]);
  return NextResponse.json({ ok: true });
}
