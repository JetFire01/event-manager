import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { BLOCK_TYPES, EVENT_SECTION_BLOCKS } from "@/lib/blocks";
import { generateUniqueCode, hashPassword, validatePassword } from "@/lib/event-access";
import { addPeopleToEvent, normalizeUsername } from "@/lib/invites";
import { currencyOf, isCurrency } from "@/lib/currency";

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
    omit: { chatId: true }, // общий чат в Telegram — служебное, наружу не отдаём
    include: {
      _count: { select: { participants: true } },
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
  const datePlace = parseDatePlace(body.datePlace);
  if (typeof datePlace === "string") {
    return NextResponse.json({ error: datePlace }, { status: 400 });
  }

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
  if (body.currency !== undefined && !isCurrency(body.currency)) {
    return NextResponse.json({ error: "Валюта — BYN, USD, EUR или CHF" }, { status: 400 });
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
        currency: currencyOf(body.currency),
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

    let equipmentItems: Array<{ name: string; quantity?: string; itemMode?: string }> = [];
    if (template) {
      try { equipmentItems = JSON.parse(template.equipmentItems); } catch {}
    }

    for (const [order, type] of EVENT_SECTION_BLOCKS.entries()) {
      const block = await tx.block.create({
        data: {
          eventId: created.id,
          type,
          title: BLOCK_TYPES[type].defaultTitle,
          config: type === "date_place" ? JSON.stringify(datePlace) : "{}",
          sortOrder: order,
        },
      });

      if (type === "equipment" && Array.isArray(equipmentItems) && equipmentItems.length > 0) {
        const items = equipmentItems
          .filter((item) => item && typeof item.name === "string" && item.name.trim())
          .map((item, index) => {
            const data: Record<string, unknown> = {
              itemMode: item.itemMode === "buy" ? "buy" : "bring",
            };
            if (item.quantity) data.quantity = item.quantity;
            return {
              blockId: block.id,
              name: item.name.trim(),
              data: JSON.stringify(data),
              sortOrder: index,
            };
          });
        if (items.length > 0) {
          await tx.blockItem.createMany({ data: items });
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

// Даты и место из окна создания — сразу в раздел «Даты» (те же поля, что там).
// Возвращает конфиг блока или текст ошибки.
function parseDatePlace(value: unknown): Record<string, string> | string {
  if (value === undefined || value === null) return {};
  const invalid = "Некорректные даты или место";
  if (typeof value !== "object" || Array.isArray(value)) return invalid;
  const formats: Record<string, RegExp> = {
    startDate: /^\d{4}-\d{2}-\d{2}$/,
    startTime: /^\d{2}:\d{2}$/,
    endDate: /^\d{4}-\d{2}-\d{2}$/,
    endTime: /^\d{2}:\d{2}$/,
    place: /^[\s\S]{0,200}$/,
  };
  const config: Record<string, string> = {};
  for (const [key, format] of Object.entries(formats)) {
    const raw = (value as Record<string, unknown>)[key];
    if (raw === undefined || raw === null || raw === "") continue;
    if (typeof raw !== "string") return invalid;
    const text = raw.trim();
    if (!text) continue;
    if (!format.test(text)) return invalid;
    config[key] = text;
  }
  if (config.startDate && config.endDate && config.endDate < config.startDate) {
    return "Конец раньше начала";
  }
  return config;
}
