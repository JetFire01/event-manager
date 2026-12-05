import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { isParticipant, rejectIfArchived } from "@/lib/event-access";

// Новый порядок строк блока (перетаскивание в «Еде и покупках»): { itemIds } — все строки
// блока в нужном порядке. Порядок общий для всех участников.
export async function PUT(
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

  const body = await request.json().catch(() => null);
  const itemIds: unknown = body?.itemIds;
  if (
    !Array.isArray(itemIds) ||
    !itemIds.every((id) => typeof id === "string") ||
    new Set(itemIds).size !== itemIds.length
  ) {
    return NextResponse.json({ error: "Некорректный порядок" }, { status: 400 });
  }

  const block = await prisma.block.findUnique({
    where: { id: blockId },
    select: { eventId: true, items: { select: { id: true } } },
  });
  if (!block || block.eventId !== eventId) {
    return NextResponse.json({ error: "Блок не найден" }, { status: 404 });
  }
  // Пока человек перетаскивал, кто-то добавил или удалил строку — порядок устарел.
  const current = new Set(block.items.map((i) => i.id));
  if (itemIds.length !== current.size || !itemIds.every((id) => current.has(id))) {
    return NextResponse.json({ error: "Список изменился — обновите страницу" }, { status: 409 });
  }

  await prisma.$transaction(
    (itemIds as string[]).map((id, index) =>
      prisma.blockItem.update({ where: { id }, data: { sortOrder: index }, select: { id: true } })
    )
  );
  return NextResponse.json({ ok: true });
}
