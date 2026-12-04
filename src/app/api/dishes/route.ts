import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { cleanIngredients, DISH_NAME_MIN, findDuplicateDish } from "@/lib/dishes";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }
  const dishes = await prisma.dish.findMany();
  // Сортируем здесь: SQLite сравнивает кириллицу побайтно, «а» оказалась бы после «Я».
  dishes.sort((a, b) => a.name.localeCompare(b.name, "ru", { sensitivity: "base" }));
  return NextResponse.json(dishes);
}

export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (name.length < DISH_NAME_MIN) {
    return NextResponse.json(
      { error: "Название должно содержать минимум 2 символа" },
      { status: 400 }
    );
  }
  const ingredients = cleanIngredients(body.ingredients ?? []);
  if (!ingredients) {
    return NextResponse.json({ error: "Продукты должны быть списком" }, { status: 400 });
  }

  if (await findDuplicateDish(name)) {
    return NextResponse.json(
      { error: "Блюдо с таким названием уже есть" },
      { status: 409 }
    );
  }

  const dish = await prisma.dish.create({
    data: { name, ingredients: JSON.stringify(ingredients), createdBy: user.userId },
  });
  return NextResponse.json(dish, { status: 201 });
}
