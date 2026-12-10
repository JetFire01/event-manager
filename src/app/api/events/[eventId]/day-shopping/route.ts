import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { isParticipant } from "@/lib/event-access";
import { parseIngredients } from "@/lib/dishes";
import { aiRecipes } from "@/lib/dish-ai";
import { buildPresence } from "@/lib/presence";
import { dayDishes, nameKey, sumIngredients, type DayShopping, type Ingredient } from "@/lib/day-shopping";

// «Список покупок на один день» (src/lib/day-shopping.ts): ?date=YYYY-MM-DD.
// Только чтение, поэтому работает и в архиве.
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
  const date = request.nextUrl.searchParams.get("date") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Некорректная дата" }, { status: 400 });
  }
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: {
      startDate: true,
      endDate: true,
      blocks: { select: { id: true, type: true, config: true, items: { select: { id: true, name: true, data: true } } } },
      participants: {
        select: {
          attending: true,
          user: { select: { id: true, nickname: true } },
          surveyResponses: { select: { blockId: true, response: true } },
        },
      },
    },
  });
  if (!event) {
    return NextResponse.json({ error: "Ивент не найден" }, { status: 404 });
  }
  const dishes = dayDishes(event, date);
  const people = buildPresence(event)?.days.find((d) => d.date === date)?.present.length ?? 0;

  // Рецепты из справочника; совпадение названия без учёта регистра, при повторе — самое раннее блюдо.
  const keys = new Set(dishes.map(nameKey));
  const recipes = new Map<string, Ingredient[]>();
  for (const d of await prisma.dish.findMany({ orderBy: { createdAt: "asc" } })) {
    const key = nameKey(d.name);
    if (keys.has(key) && !recipes.has(key)) recipes.set(key, parseIngredients(d.ingredients));
  }
  const unknown = [...new Map(dishes.filter((n) => !recipes.has(nameKey(n))).map((n) => [nameKey(n), n])).values()];
  const ai = unknown.length && people > 0 ? await aiRecipes(unknown) : new Map<string, Ingredient[]>();
  for (const [key, ingredients] of ai) recipes.set(key, ingredients);

  const result: DayShopping = {
    date,
    people,
    dishes,
    items: sumIngredients(dishes, recipes, people),
    ai: unknown.filter((n) => ai.has(nameKey(n))),
    missing: people > 0 ? unknown.filter((n) => !ai.has(nameKey(n))) : [],
  };
  return NextResponse.json(result);
}
