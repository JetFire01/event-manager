import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";

// Участник открыл тусовку. При самом первом заходе она открывается на опроснике
// (firstVisit), а после «Сохранить ответы» вкладки «Опросник» нет (surveyDone).
// Сам заход — не изменение тусовки: «последнюю активность» не сдвигает. В архиве ответы
// не сохранить, поэтому туда опросник не открывается.
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ eventId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }
  const { eventId } = await params;
  const participant = await prisma.participant.findUnique({
    where: { eventId_userId: { eventId, userId: user.userId } },
    select: {
      id: true,
      surveyOpenedAt: true,
      surveyDoneAt: true,
      updatedAt: true,
      event: { select: { archivedAt: true } },
    },
  });
  if (!participant) {
    return NextResponse.json({ error: "Нет доступа к этому ивенту" }, { status: 403 });
  }
  let firstVisit = false;
  if (!participant.surveyOpenedAt && !participant.event.archivedAt) {
    // Две вкладки сразу — первым считается только один заход.
    const { count } = await prisma.participant.updateMany({
      where: { id: participant.id, surveyOpenedAt: null },
      data: { surveyOpenedAt: new Date(), updatedAt: participant.updatedAt },
    });
    firstVisit = count > 0;
  }
  return NextResponse.json({ firstVisit, surveyDone: !!participant.surveyDoneAt });
}
