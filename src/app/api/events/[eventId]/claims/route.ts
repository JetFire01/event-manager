import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { touchEvent } from "@/lib/activity";
import { getCurrentUser } from "@/lib/auth";
import { isParticipant, rejectIfArchived } from "@/lib/event-access";
import { claimLimit, seatDirection } from "@/lib/seats";
import { stayOf, staysOverlap } from "@/lib/lodging";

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

  const itemData = JSON.parse(blockItem.data);
  const limit = claimLimit(blockItem.block.type, claimType, itemData);
  // В каждую сторону — только один транспорт: чтобы пересесть, сначала «Не поеду» в текущем.
  const direction = blockItem.block.type === "transport" ? seatDirection(itemData, claimType) : null;
  // Ночлег — тоже один за ночь: чтобы переселиться, сначала «Не живу» в текущем.
  const stay = blockItem.block.type === "tent" && claimType === "book_spot" ? stayOf(itemData) : null;

  // Проверки и запись — в одной транзакции, иначе двое разом займут последнее место.
  const result = await prisma.$transaction(async (tx) => {
    if (direction) {
      const mine = await tx.claim.findMany({
        where: {
          userId: user.userId,
          blockItemId: { not: blockItemId },
          blockItem: { block: { eventId, type: "transport" } },
        },
        select: { claimType: true, blockItem: { select: { name: true, data: true } } },
      });
      const taken = mine.find((c) => seatDirection(JSON.parse(c.blockItem.data), c.claimType) === direction);
      if (taken) return { busy: taken.blockItem.name };
    }
    if (stay) {
      const mine = await tx.claim.findMany({
        where: {
          userId: user.userId,
          claimType: "book_spot",
          blockItemId: { not: blockItemId },
          blockItem: { block: { eventId, type: "tent" } },
        },
        select: { blockItem: { select: { name: true, data: true } } },
      });
      const taken = mine.find((c) => staysOverlap(stayOf(JSON.parse(c.blockItem.data)), stay));
      if (taken) return { busy: taken.blockItem.name };
    }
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
  if (!result) {
    return NextResponse.json({ error: "Свободных мест нет" }, { status: 409 });
  }
  if ("busy" in result && stay) {
    return NextResponse.json(
      { error: `В эти ночи вы уже живёте: «${result.busy}». Чтобы переселиться, сначала нажмите там «Не живу»` },
      { status: 409 }
    );
  }
  if ("busy" in result) {
    const where = direction === "back" ? "обратно" : "туда";
    return NextResponse.json(
      { error: `Вы уже едете ${where}: «${result.busy}». Чтобы пересесть, сначала нажмите там «Не поеду»` },
      { status: 409 }
    );
  }

  return NextResponse.json(result);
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
