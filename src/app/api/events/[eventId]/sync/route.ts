import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { isParticipant } from "@/lib/event-access";
import { eventLastActivity } from "@/lib/activity";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ eventId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }
  const { eventId } = await params;
  if (!(await isParticipant(eventId, user.userId))) {
    return NextResponse.json({ error: "Нет доступа к этому ивенту" }, { status: 403 });
  }

  const activity = await eventLastActivity(eventId);
  if (!activity) {
    return NextResponse.json({ error: "Ивент не найден" }, { status: 404 });
  }
  return NextResponse.json(activity);
}
