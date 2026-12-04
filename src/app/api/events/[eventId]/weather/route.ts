import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { isParticipant } from "@/lib/event-access";
import { eventEnd, eventPlace, eventStart, localDay } from "@/lib/lifecycle";
import { eventWeather } from "@/lib/weather";

// Прогноз погоды на дни тусовки для раздела «Даты» (src/lib/weather.ts).
export async function GET(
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
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: {
      startDate: true,
      endDate: true,
      blocks: { where: { type: "date_place" }, select: { type: true, config: true } },
    },
  });
  if (!event) {
    return NextResponse.json({ error: "Ивент не найден" }, { status: 404 });
  }
  const lang = request.nextUrl.searchParams.get("lang") === "en" ? "en" : "ru";
  try {
    const weather = await eventWeather(
      eventPlace(event),
      eventStart(event),
      eventEnd(event),
      localDay(new Date()),
      lang
    );
    return NextResponse.json(weather);
  } catch (err) {
    console.error("[weather]", err);
    return NextResponse.json({ error: "Не удалось получить прогноз погоды" }, { status: 502 });
  }
}
