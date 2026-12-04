import { prisma } from "@/lib/db";
import { touchEvent } from "@/lib/activity";

function parse(json: string): Record<string, unknown> {
  try {
    const value = JSON.parse(json);
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

export type RemoveResult =
  | { ok: true }
  | { ok: false; reason: "not_found" }
  | { ok: false; reason: "creator" }
  | { ok: false; reason: "paid"; items: string[] };

// Убирает человека из тусовки: участие, ответы опросника (каскадом) и его отметки
// («еду в машине», «живу в палатке», «беру», «участвую»).
// Кто за что-то платил, не удаляется: иначе его деньги пропадут из расчёта.
// Сначала надо сменить плательщика.
export async function removeParticipant(eventId: string, userId: string): Promise<RemoveResult> {
  const [event, participant] = await Promise.all([
    prisma.event.findUnique({ where: { id: eventId }, select: { createdBy: true } }),
    prisma.participant.findUnique({
      where: { eventId_userId: { eventId, userId } },
      include: { user: { select: { nickname: true } } },
    }),
  ]);
  if (!event || !participant) return { ok: false, reason: "not_found" };
  if (event.createdBy === userId) return { ok: false, reason: "creator" };

  const nickname = participant.user.nickname;
  const isPayer = (id: unknown, name: unknown) =>
    typeof id === "string" && id ? id === userId : typeof name === "string" && !!name && name === nickname;

  const [items, purchases, transfers] = await Promise.all([
    prisma.blockItem.findMany({ where: { block: { eventId } }, select: { name: true, data: true } }),
    prisma.purchase.findMany({ where: { eventId, buyerId: userId }, select: { item: true } }),
    prisma.transfer.count({ where: { eventId, OR: [{ fromUserId: userId }, { toUserId: userId }] } }),
  ]);
  const paid = [
    ...items
      .filter(({ data }) => {
        const d = parse(data);
        return isPayer(d.buyerUserId, d.buyerName) || isPayer(d.fuelBuyerUserId, d.fuelBuyerName);
      })
      .map((i) => i.name),
    ...purchases.map((p) => p.item),
  ];
  if (paid.length || transfers) return { ok: false, reason: "paid", items: paid };

  await prisma.$transaction([
    prisma.claim.deleteMany({ where: { userId, blockItem: { block: { eventId } } } }),
    prisma.participant.delete({ where: { id: participant.id } }),
  ]);
  await touchEvent(eventId);
  return { ok: true };
}
