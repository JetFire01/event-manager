import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { cleanIngredients, DISH_NAME_MIN, findDuplicateDish } from "@/lib/dishes";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ dishId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }
  const { dishId } = await params;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Нет данных" }, { status: 400 });
  }

  const data: { name?: string; ingredients?: string } = {};
  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (name.length < DISH_NAME_MIN) {
      return NextResponse.json(
        { error: "Название должно содержать минимум 2 символа" },
        { status: 400 }
      );
    }
    data.name = name;
  }
  if (body.ingredients !== undefined) {
    const ingredients = cleanIngredients(body.ingredients);
    if (!ingredients) {
      return NextResponse.json({ error: "Продукты должны быть списком" }, { status: 400 });
    }
    data.ingredients = JSON.stringify(ingredients);
  }

  const existing = await prisma.dish.findUnique({ where: { id: dishId }, select: { id: true } });
  if (!existing) {
    return NextResponse.json({ error: "Блюдо не найдено" }, { status: 404 });
  }
  if (data.name && (await findDuplicateDish(data.name, dishId))) {
    return NextResponse.json(
      { error: "Блюдо с таким названием уже есть" },
      { status: 409 }
    );
  }

  const dish = await prisma.dish.update({ where: { id: dishId }, data });
  return NextResponse.json(dish);
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ dishId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }
  const { dishId } = await params;
  const { count } = await prisma.dish.deleteMany({ where: { id: dishId } });
  if (count === 0) {
    return NextResponse.json({ error: "Блюдо не найдено" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
