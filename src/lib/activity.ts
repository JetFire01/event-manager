import { prisma } from "@/lib/db";

// Время последнего изменения чего-либо в ивенте: сам ивент, блоки, позиции,
// отметки, ответы опросника, участники.
export async function eventLastActivity(eventId: string) {
  const [event, blocks, items, claims, responses, participants] = await Promise.all([
    prisma.event.findUnique({ where: { id: eventId }, select: { updatedAt: true } }),
    prisma.block.aggregate({ where: { eventId }, _max: { updatedAt: true } }),
    prisma.blockItem.aggregate({ where: { block: { eventId } }, _max: { updatedAt: true } }),
    prisma.claim.aggregate({
      where: { blockItem: { block: { eventId } } },
      _max: { updatedAt: true },
    }),
    prisma.surveyResponse.aggregate({
      where: { block: { eventId } },
      _max: { updatedAt: true },
    }),
    prisma.participant.aggregate({
      where: { eventId },
      _max: { updatedAt: true },
      _count: true,
    }),
  ]);
  if (!event) return null;

  const candidates = [
    event.updatedAt,
    blocks._max.updatedAt,
    items._max.updatedAt,
    claims._max.updatedAt,
    responses._max.updatedAt,
    participants._max.updatedAt,
  ].filter((d): d is Date => d != null);

  return {
    updatedAt: new Date(Math.max(...candidates.map((d) => d.getTime()))),
    participantCount: participants._count,
  };
}

// Удалённая запись уносит своё время изменения с собой, поэтому удаление отмечаем
// на самом ивенте: иначе открытые страницы его не заметят.
export function touchEvent(eventId: string) {
  return prisma.event.update({
    where: { id: eventId },
    data: { updatedAt: new Date() },
    select: { id: true },
  });
}
