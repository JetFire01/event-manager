import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAdminUser } from "@/lib/admin";

// Удаление любой тусовки системным админом. Для защиты от мисклика
// клиент присылает номер тусовки, который админ вводит вручную.
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ eventId: string }> }
) {
  const admin = await getAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "Нет доступа" }, { status: 403 });
  }
  const { eventId } = await params;
  const confirmCode = new URL(request.url).searchParams.get("confirm");

  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { id: true, title: true, code: true },
  });
  if (!event) {
    return NextResponse.json({ error: "Ивент не найден" }, { status: 404 });
  }
  if (!event.code || confirmCode !== event.code) {
    return NextResponse.json({ error: "Номер для подтверждения не совпадает" }, { status: 400 });
  }

  await prisma.event.delete({ where: { id: eventId } });
  console.log(`[admin] ${admin.userId} удалил тусовку «${event.title}» (№ ${event.code})`);
  return NextResponse.json({ ok: true });
}
