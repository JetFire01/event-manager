import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { PLACE_ERROR, templatePlace } from "@/lib/event-template";

export async function GET() {
  const templates = await prisma.eventTemplate.findMany();
  // По алфавиту, как остальные справочники; сортируем здесь — SQLite сравнивает кириллицу побайтно.
  templates.sort((a, b) => a.name.localeCompare(b.name, "ru", { sensitivity: "base" }));
  return NextResponse.json(templates);
}

export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const { name, equipmentItems } = body;
  const place = templatePlace(body.place);
  if (place === undefined) {
    return NextResponse.json({ error: PLACE_ERROR }, { status: 400 });
  }

  if (!name || typeof name !== "string" || name.trim().length < 2) {
    return NextResponse.json(
      { error: "Название должно содержать минимум 2 символа" },
      { status: 400 }
    );
  }

  const template = await prisma.eventTemplate.create({
    data: {
      name: name.trim(),
      place,
      equipmentItems: JSON.stringify(
        Array.isArray(equipmentItems) ? equipmentItems : []
      ),
      createdBy: user.userId,
    },
  });

  return NextResponse.json(template, { status: 201 });
}
