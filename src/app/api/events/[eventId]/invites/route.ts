import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { isParticipant, rejectIfArchived } from "@/lib/event-access";
import { addPeopleToEvent, normalizeUsername } from "@/lib/invites";
import { touchEvent } from "@/lib/activity";

// Пригласить человека по @username (раздел «Участники»). Может любой участник:
// номер тусовки и так есть у всех.
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ eventId: string }> }
) {
  const { eventId } = await params;
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }
  if (!(await isParticipant(eventId, user.userId))) {
    return NextResponse.json({ error: "Нет доступа к этому ивенту" }, { status: 403 });
  }
  const archived = await rejectIfArchived(eventId);
  if (archived) return archived;

  const body = await request.json().catch(() => ({}));
  const username = normalizeUsername(body.username);
  if (!username) {
    return NextResponse.json({ error: "Некорректный @username" }, { status: 400 });
  }

  const [result] = await addPeopleToEvent(eventId, [username], user.userId);
  await touchEvent(eventId);
  return NextResponse.json(result);
}
