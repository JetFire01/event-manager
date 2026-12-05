// Тусовка со всем, что нужно для расчётов: вещи, покупки, «кто кому должен».
// Для бота и фоновых задач (сайт получает то же через GET /api/events/[id]).
import { type Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";

// Строки блока — в порядке, который задали перетаскиванием (у всех одинаковый).
export const ITEM_ORDER = [{ sortOrder: "asc" }, { id: "asc" }] satisfies Prisma.BlockItemOrderByWithRelationInput[];

export const EVENT_DETAILS = {
  blocks: {
    orderBy: { sortOrder: "asc" },
    include: { items: { orderBy: ITEM_ORDER, include: { claims: { include: { user: { select: { id: true, nickname: true } } } } } } },
  },
  participants: {
    include: { user: { select: { id: true, nickname: true, telegramId: true } }, surveyResponses: true },
  },
  purchases: { include: { buyer: { select: { id: true, nickname: true } } } },
  transfers: { select: { id: true, fromUserId: true, toUserId: true, amount: true }, orderBy: { createdAt: "asc" } },
} satisfies Prisma.EventInclude;

export function loadEvent(id: string) {
  return prisma.event.findUnique({ where: { id }, include: EVENT_DETAILS });
}

export type DetailedEvent = NonNullable<Awaited<ReturnType<typeof loadEvent>>>;
