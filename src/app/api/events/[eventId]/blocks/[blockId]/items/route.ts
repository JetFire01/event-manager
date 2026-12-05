import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { type Prisma } from "@/generated/prisma/client";
import { touchEvent } from "@/lib/activity";
import { getCurrentUser } from "@/lib/auth";
import { isParticipant, rejectIfArchived } from "@/lib/event-access";
import { AUTHOR_KEYS } from "@/lib/blocks";
import { drinkKey, forgetDrink, renameDrink, type AlcoholResponse } from "@/lib/alcohol";

const DUPLICATE_DRINK = "Такой напиток уже есть";

// Два напитка с одним названием смешали бы отметки «Пью» (они хранятся по названию).
async function drinkExists(blockId: string, name: string, exceptId?: string) {
  const items = await prisma.blockItem.findMany({ where: { blockId }, select: { id: true, name: true } });
  return items.some((i) => i.id !== exceptId && drinkKey(i.name) === drinkKey(name));
}

// Отметки «Пью» хранятся в ответах на вопрос про алкоголь — переносим их вслед за напитком.
async function updateDrinkResponses(
  tx: Prisma.TransactionClient,
  blockId: string,
  change: (response: AlcoholResponse) => AlcoholResponse | null
) {
  const responses = await tx.surveyResponse.findMany({ where: { blockId }, select: { id: true, response: true } });
  for (const r of responses) {
    let parsed: AlcoholResponse;
    try {
      parsed = JSON.parse(r.response);
    } catch {
      continue;
    }
    const next = parsed && typeof parsed === "object" ? change(parsed) : null;
    if (next) {
      await tx.surveyResponse.update({
        where: { id: r.id },
        data: { response: JSON.stringify(next), version: { increment: 1 } },
      });
    }
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ eventId: string; blockId: string }> }
) {
  const { eventId, blockId } = await params;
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
  if (typeof body.name !== "string" || !body.name.trim()) {
    return NextResponse.json({ error: "Название обязательно" }, { status: 400 });
  }

  const block = await prisma.block.findUnique({
    where: { id: blockId },
    select: { type: true, eventId: true, event: { select: { createdBy: true } } },
  });
  if (!block || block.eventId !== eventId) {
    return NextResponse.json({ error: "Блок не найден" }, { status: 404 });
  }

  let data: Record<string, unknown> = body.data ? { ...body.data } : {};

  if (block.type === "menu") {
    data = {
      ...data,
      dayIndex: typeof data.dayIndex === "number" ? data.dayIndex : 0,
      meal: data.meal,
      suggestedByUserId: user.userId,
    };
  }
  if (block.type === "afterparty") {
    data = { ...data, authorUserId: user.userId };
  }
  if (block.type === "alcohol" && (await drinkExists(blockId, body.name))) {
    return NextResponse.json({ error: DUPLICATE_DRINK }, { status: 409 });
  }

  // Новая строка — в конец блока.
  const last = await prisma.blockItem.aggregate({ where: { blockId }, _max: { sortOrder: true } });
  const item = await prisma.blockItem.create({
    data: {
      blockId,
      name: body.name,
      data: JSON.stringify(data),
      sortOrder: (last._max.sortOrder ?? -1) + 1,
    },
  });

  return NextResponse.json(item, { status: 201 });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ eventId: string; blockId: string }> }
) {
  const { eventId, blockId } = await params;
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }
  if (!(await isParticipant(eventId, user.userId))) {
    return NextResponse.json({ error: "Нет доступа к этому ивенту" }, { status: 403 });
  }
  const archived = await rejectIfArchived(eventId);
  if (archived) return archived;

  const block = await prisma.block.findUnique({
    where: { id: blockId },
    select: { eventId: true },
  });
  if (!block || block.eventId !== eventId) {
    return NextResponse.json({ error: "Блок не найден" }, { status: 404 });
  }

  const body = await request.json();

  if (body.updateBlock) {
    const updated = await prisma.block.update({
      where: { id: blockId },
      data: {
        config: JSON.stringify(body.config),
      },
    });
    return NextResponse.json(updated);
  }

  const { itemId, ...data } = body;

  const existing = await prisma.blockItem.findUnique({
    where: { id: itemId },
    select: { blockId: true, name: true, data: true, block: { select: { type: true } } },
  });
  if (!existing || existing.blockId !== blockId) {
    return NextResponse.json({ error: "Позиция не найдена" }, { status: 404 });
  }
  const newName = typeof data.name === "string" && data.name ? (data.name as string) : null;
  const renamedDrink = existing.block.type === "alcohol" && newName !== null && newName !== existing.name;
  if (renamedDrink && (await drinkExists(blockId, newName, itemId))) {
    return NextResponse.json({ error: DUPLICATE_DRINK }, { status: 409 });
  }

  // Автор блюда меню и заметки не меняется правкой: от него зависит, кто может удалить.
  const authorKey = AUTHOR_KEYS[existing.block.type];
  if (authorKey && data.data && typeof data.data === "object") {
    let author: unknown = null;
    try {
      author = JSON.parse(existing.data)[authorKey] ?? null;
    } catch {}
    data.data = { ...data.data, [authorKey]: author };
  }

  const item = await prisma.$transaction(async (tx) => {
    const updated = await tx.blockItem.update({
      where: { id: itemId },
      data: {
        ...(data.name && { name: data.name }),
        ...(data.data && { data: JSON.stringify(data.data) }),
      },
    });
    // Кто пил напиток под старым названием, пьёт его и под новым.
    if (renamedDrink) await updateDrinkResponses(tx, blockId, (r) => renameDrink(r, existing.name, newName));
    return updated;
  });

  return NextResponse.json(item);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ eventId: string; blockId: string }> }
) {
  const { eventId, blockId } = await params;
  const { searchParams } = new URL(request.url);
  const itemId = searchParams.get("itemId");

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }
  if (!(await isParticipant(eventId, user.userId))) {
    return NextResponse.json({ error: "Нет доступа к этому ивенту" }, { status: 403 });
  }
  const archived = await rejectIfArchived(eventId);
  if (archived) return archived;

  if (!itemId) {
    const block = await prisma.block.findUnique({
      where: { id: blockId },
      select: { eventId: true },
    });
    if (!block || block.eventId !== eventId) {
      return NextResponse.json({ error: "Блок не найден" }, { status: 404 });
    }
    await prisma.$transaction([
      prisma.block.delete({ where: { id: blockId } }),
      touchEvent(eventId),
    ]);
    return NextResponse.json({ ok: true });
  }

  const item = await prisma.blockItem.findUnique({
    where: { id: itemId },
    select: {
      name: true,
      data: true,
      block: { select: { id: true, type: true, eventId: true, event: { select: { createdBy: true } } } },
    },
  });
  if (!item || item.block.eventId !== eventId) {
    return NextResponse.json({ error: "Позиция не найдена" }, { status: 404 });
  }

  // Заметку удаляют автор или организатор. На странице «Еда и покупки» права у всех
  // одинаковые: блюдо меню может удалить любой участник.
  const authorKey = item.block.type === "menu" ? undefined : AUTHOR_KEYS[item.block.type];
  if (authorKey) {
    const isAdmin = item.block.event.createdBy === user.userId;
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(item.data);
    } catch {}
    const ownerId = parsed[authorKey] ?? null;
    const isOwner = ownerId !== null && ownerId === user.userId;
    if (!isAdmin && !isOwner) {
      return NextResponse.json({ error: "Нет доступа" }, { status: 403 });
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.blockItem.delete({ where: { id: itemId } });
    if (item.block.type === "alcohol") {
      await updateDrinkResponses(tx, item.block.id, (r) => forgetDrink(r, item.name));
    }
    await tx.event.update({ where: { id: eventId }, data: { updatedAt: new Date() }, select: { id: true } });
  });
  return NextResponse.json({ ok: true });
}
