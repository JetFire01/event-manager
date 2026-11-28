import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAdminUser } from "@/lib/admin";
import { eventLastActivity } from "@/lib/activity";

// Все тусовки для системного админа — только сводка, без содержимого.
export async function GET() {
  if (!(await getAdminUser())) {
    return NextResponse.json({ error: "Нет доступа" }, { status: 403 });
  }

  const events = await prisma.event.findMany({
    select: {
      id: true,
      title: true,
      code: true,
      passwordHash: true,
      startDate: true,
      endDate: true,
      createdAt: true,
      createdBy: true,
    },
  });
  const creators = await prisma.user.findMany({
    where: { id: { in: [...new Set(events.map((e) => e.createdBy))] } },
    select: { id: true, nickname: true, telegramUsername: true },
  });
  const byId = new Map(creators.map((u) => [u.id, u]));

  const rows = await Promise.all(
    events.map(async (e) => {
      const activity = await eventLastActivity(e.id);
      const creator = byId.get(e.createdBy);
      return {
        id: e.id,
        title: e.title,
        code: e.code,
        hasPassword: !!e.passwordHash,
        startDate: e.startDate,
        endDate: e.endDate,
        createdAt: e.createdAt,
        creator: creator
          ? { nickname: creator.nickname, telegramUsername: creator.telegramUsername }
          : null,
        participantCount: activity?.participantCount ?? 0,
        lastActivity: activity?.updatedAt ?? e.createdAt,
      };
    })
  );

  // Самые давно неактивные — сверху.
  rows.sort((a, b) => new Date(a.lastActivity).getTime() - new Date(b.lastActivity).getTime());
  return NextResponse.json(rows);
}
