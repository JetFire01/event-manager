import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { BLOCK_TYPES, BlockType } from "@/lib/blocks";
import { generateUniqueCode, hashPassword, validatePassword } from "@/lib/event-access";
import { addPeopleToEvent, normalizeUsername } from "@/lib/invites";

// Список ивентов — только те, где пользователь участник.
// Чужие ивенты не видны: к ним присоединяются по номеру (/api/events/join).
export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json([]);
  }

  const events = await prisma.event.findMany({
    where: { participants: { some: { userId: user.userId } } },
    orderBy: { createdAt: "desc" },
    include: {
      _count: { select: { participants: true } },
      blocks: { select: { type: true } },
    },
  });

  return NextResponse.json(
    events.map(({ passwordHash, ...e }) => ({ ...e, hasPassword: !!passwordHash }))
  );
}

export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }

  const body = await request.json();
  const { title, description, startDate, endDate, numDays, eventTypeId, password, invite } = body;

  // Участники по @username в Telegram
  const rawInvites: unknown[] = Array.isArray(invite) ? invite : [];
  if (rawInvites.length > 50) {
    return NextResponse.json({ error: "Слишком много участников за раз" }, { status: 400 });
  }
  const invalid = rawInvites.filter((u) => !normalizeUsername(u));
  if (invalid.length) {
    return NextResponse.json(
      { error: `Некорректный @username: ${invalid.map(String).join(", ")}` },
      { status: 400 }
    );
  }
  const usernames = rawInvites.map((u) => normalizeUsername(u)!);

  // Пустой пароль — открытый ивент (присоединиться можно по одному номеру).
  let passwordHash: string | null = null;
  if (password !== undefined && password !== null && password !== "") {
    const err = validatePassword(password);
    if (err) {
      return NextResponse.json({ error: err }, { status: 400 });
    }
    passwordHash = await hashPassword(password);
  }
  const code = await generateUniqueCode();

  if (!title || typeof title !== "string" || title.trim().length < 2) {
    return NextResponse.json(
      { error: "Название должно содержать минимум 2 символа" },
      { status: 400 }
    );
  }

  for (const value of [description, startDate, endDate]) {
    if (value !== undefined && value !== null && typeof value !== "string") {
      return NextResponse.json(
        { error: "Описание и даты должны быть строками" },
        { status: 400 }
      );
    }
  }

  const days = Number(numDays);
  if (numDays !== undefined && (!Number.isInteger(days) || days < 1 || days > 60)) {
    return NextResponse.json(
      { error: "numDays должен быть целым числом от 1 до 60" },
      { status: 400 }
    );
  }

  const template = eventTypeId
    ? await prisma.eventTemplate.findUnique({ where: { id: eventTypeId } })
    : null;

  const event = await prisma.$transaction(async (tx) => {
    const created = await tx.event.create({
      data: {
        title: title.trim(),
        description: description?.trim() || null,
        startDate: startDate || null,
        endDate: endDate || null,
        numDays: numDays ? days : 1,
        eventTypeId: template ? template.id : null,
        createdBy: user.userId,
        code,
        passwordHash,
      },
    });

    // Auto-join creator as participant
    await tx.participant.create({
      data: {
        eventId: created.id,
        userId: user.userId,
        attending: "yes",
      },
    });

    if (template) {
      let blockTypes: string[] = [];
      let foodNorms: unknown[] = [];
      let equipmentItems: Array<{ name: string; quantity?: string; itemMode?: string }> = [];
      try { blockTypes = JSON.parse(template.blockTypes); } catch {}
      try { foodNorms = JSON.parse(template.foodNorms); } catch {}
      try { equipmentItems = JSON.parse(template.equipmentItems); } catch {}

      let order = 0;
      for (const type of blockTypes) {
        const config = BLOCK_TYPES[type as BlockType];
        if (!config) continue;
        const blockConfig: Record<string, unknown> = {};
        if (type === "food" && Array.isArray(foodNorms) && foodNorms.length > 0) {
          blockConfig.foodNorms = foodNorms;
        }
        const block = await tx.block.create({
          data: {
            eventId: created.id,
            type,
            title: config.defaultTitle,
            config: JSON.stringify(blockConfig),
            sortOrder: order++,
          },
        });

        if (type === "equipment" && Array.isArray(equipmentItems) && equipmentItems.length > 0) {
          const items = equipmentItems
            .filter((item) => item && typeof item.name === "string" && item.name.trim())
            .map((item) => {
              const data: Record<string, unknown> = {
                itemMode: item.itemMode === "buy" ? "buy" : "bring",
              };
              if (item.quantity) data.quantity = item.quantity;
              return {
                blockId: block.id,
                name: item.name.trim(),
                data: JSON.stringify(data),
              };
            });
          if (items.length > 0) {
            await tx.blockItem.createMany({ data: items });
          }
        }
      }
    }

    return created;
  });

  const invites = usernames.length
    ? await addPeopleToEvent(event.id, usernames, user.userId)
    : [];

  const { passwordHash: _hash, ...created } = event;
  return NextResponse.json({ ...created, hasPassword: !!_hash, invites }, { status: 201 });
}
