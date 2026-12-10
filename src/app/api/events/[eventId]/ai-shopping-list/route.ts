import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { isParticipant, rejectIfArchived } from "@/lib/event-access";
import { callGemini } from "@/lib/gemini";
import { parseIngredients } from "@/lib/dishes";
import { nameKey, type Ingredient } from "@/lib/day-shopping";
import {
  existingPurchases,
  menuServings,
  NeedList,
  subtractExisting,
  suggestedItem,
  type Serving,
} from "@/lib/trip-shopping";

// «Сгенерировать список» в «Еде и покупках» (расчёт — src/lib/trip-shopping.ts): блюда из
// справочника считает код, продукты для остальных подбирает ИИ, из итога вычитается то, что уже
// есть в «Общем списке покупок». Ничего не сохраняет — сохраняет окно после «Одобрить».

interface AIShoppingItem {
  name: string;
  quantity: string;
  dishes?: string[];
}

interface AIShoppingResult {
  items: AIShoppingItem[];
  rationale: string;
}

const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string", description: "Название продукта" },
          quantity: {
            type: "string",
            description: "Количество на всех с единицей: кг, г, шт, л или мл, например '5 кг' или '12 шт'",
          },
          dishes: {
            type: "array",
            items: { type: "string" },
            description: "Для каких блюд из списка нужен продукт — названия точно как в запросе",
          },
        },
        required: ["name", "quantity"],
      },
    },
    rationale: {
      type: "string",
      description:
        "Краткое объяснение (1-3 предложения) — учтены ли замечания афтепати, как считалось количество",
    },
  },
  required: ["items", "rationale"],
};

function safeParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const unique = (names: string[]) => [...new Map(names.map((n) => [nameKey(n), n])).values()];

export async function POST(
  request: NextRequest,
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
  const archived = await rejectIfArchived(eventId);
  if (archived) return archived;
  const body = await request.json().catch(() => ({}));
  const extraInstructions: string | undefined =
    typeof body?.extraInstructions === "string" ? body.extraInstructions.trim() : undefined;

  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: {
      startDate: true,
      endDate: true,
      eventTypeId: true,
      eventType: { select: { name: true } },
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

  if (!event.blocks.find((b) => b.type === "menu")?.items.length) {
    return NextResponse.json(
      { error: "В блоке Меню нет блюд. Сначала добавьте блюда." },
      { status: 400 }
    );
  }
  const servings = menuServings(event);

  // Рецепты из справочника; совпадение названия без учёта регистра, при повторе — самое раннее блюдо.
  const keys = new Set(servings.map((s) => nameKey(s.dish)));
  const recipes = new Map<string, Ingredient[]>();
  for (const d of await prisma.dish.findMany({ orderBy: { createdAt: "asc" } })) {
    const key = nameKey(d.name);
    if (keys.has(key) && !recipes.has(key)) recipes.set(key, parseIngredients(d.ingredients));
  }
  const needs = new NeedList();
  needs.addServings(servings, recipes);

  const existingItems = event.blocks.filter((b) => b.type === "food").flatMap((b) => b.items);
  const fromDirectory = unique(servings.filter((s) => recipes.has(nameKey(s.dish))).map((s) => s.dish));
  // Блюда не из справочника — ИИ; если в эти дни никого нет, спрашивать не о чем.
  const aiServings = servings.filter((s) => !recipes.has(nameKey(s.dish)) && s.people > 0);
  const aiDishes = unique(aiServings.map((s) => s.dish));

  let rationale = "";
  let pastCommentsConsidered = 0;
  let aiFailed = false;
  if (aiServings.length) {
    let pastComments: { eventTitle: string; comments: string[] }[] = [];
    if (event.eventTypeId) {
      const sameTypeEvents = await prisma.event.findMany({
        where: { eventTypeId: event.eventTypeId, id: { not: eventId } },
        include: { blocks: { where: { type: "afterparty" }, include: { items: true } } },
      });
      pastComments = sameTypeEvents
        .map((e) => ({ eventTitle: e.title, comments: e.blocks.flatMap((b) => b.items.map((it) => it.name)) }))
        .filter((c) => c.comments.length > 0);
    }
    const prompt = buildPrompt({
      servings: aiServings,
      existing: unique(existingItems.map((it) => it.name.trim()).filter(Boolean)),
      pastComments,
      eventTypeName: event.eventType?.name ?? null,
      extraInstructions,
    });
    try {
      const raw = await callGemini({ prompt, responseSchema: RESPONSE_SCHEMA, temperature: 0.3 });
      const parsed = safeParse<AIShoppingResult>(raw, { items: [], rationale: "" });
      const items = Array.isArray(parsed.items) ? parsed.items : [];
      for (const it of items) {
        if (typeof it?.name !== "string" || typeof it.quantity !== "string") continue;
        // Блюда — только из запроса и в их написании.
        const dishes = (Array.isArray(it.dishes) ? it.dishes : [])
          .map((d) => (typeof d === "string" ? aiDishes.find((n) => nameKey(n) === nameKey(d)) : undefined))
          .filter((d): d is string => !!d);
        needs.add(it.name, it.quantity, dishes);
      }
      aiFailed = items.length === 0;
      rationale = typeof parsed.rationale === "string" ? parsed.rationale : "";
      pastCommentsConsidered = pastComments.reduce((sum, c) => sum + c.comments.length, 0);
    } catch (err) {
      console.error("[ai-shopping-list] ИИ не ответил", err);
      aiFailed = true;
    }
  }

  const { items, covered } = subtractExisting(needs.list(), existingPurchases(existingItems));
  const people = servings.map((s) => s.people);
  return NextResponse.json({
    items: items.map(suggestedItem),
    rationale: aiFailed ? "" : rationale,
    meta: {
      menuItemsCount: servings.length,
      people: people.length ? { min: Math.min(...people), max: Math.max(...people) } : null,
      fromDirectory,
      fromAi: aiFailed ? [] : aiDishes,
      missing: aiFailed ? aiDishes : [],
      alreadyInList: covered,
      pastCommentsConsidered,
    },
  });
}

const MEAL_NAMES: Record<string, string> = { breakfast: "завтрак", lunch: "обед", dinner: "ужин" };

function buildPrompt({
  servings,
  existing,
  pastComments,
  eventTypeName,
  extraInstructions,
}: {
  servings: Serving[];
  existing: string[];
  pastComments: { eventTitle: string; comments: string[] }[];
  eventTypeName: string | null;
  extraInstructions?: string;
}): string {
  const menuList = servings
    .map((s, i) => {
      const when = [s.date, MEAL_NAMES[s.meal] ?? s.meal].filter(Boolean).join(", ");
      return `${i + 1}. "${s.dish}"${when ? ` (${when})` : ""} — ${s.people} чел.`;
    })
    .join("\n");

  const commentsBlock =
    pastComments.length > 0
      ? pastComments
          .map((c) => {
            const items = c.comments.map((x) => `   - ${x}`).join("\n");
            return `▸ Ивент "${c.eventTitle}":\n${items}`;
          })
          .join("\n")
      : "(прошлых комментариев нет)";

  return `Ты помощник-организатор тусовок. Твоя задача — посчитать продукты для блюд, которых нет в справочнике блюд.

Тип тусовки: ${eventTypeName || "не указан"}

БЛЮДА (каждая строка — одна подача; у каждой своё число людей):
${menuList}

ЗАМЕЧАНИЯ С ПРОШЛЫХ ТАКИХ ЖЕ ТУСОВОК (что было в избытке/недостатке):
${commentsBlock}

ПРОДУКТЫ, КОТОРЫЕ УЖЕ ЕСТЬ В СПИСКЕ ПОКУПОК:
${existing.length ? existing.map((n) => `- ${n}`).join("\n") : "(список пуст)"}

ЗАДАЧА:
1. Для каждой подачи придумай разумный набор ингредиентов по обычному рецепту и посчитай количество на указанное число людей.
2. Объедини одинаковые продукты разных подач в одну позицию (суммируй количества); в dishes перечисли, для каких блюд он нужен.
3. Если продукт уже есть в списке покупок выше — назови его точно так же. Количество всё равно считай полностью: что уже куплено, вычтется отдельно.
4. Учти замечания афтепати: если в прошлый раз "слишком много" чего-то — уменьши, если "не хватило" — увеличь. Кратко объясни в rationale.
5. Единицы — только кг, г, шт, л или мл.
${extraInstructions ? `\nДОПОЛНИТЕЛЬНЫЕ УКАЗАНИЯ ОТ ПОЛЬЗОВАТЕЛЯ:\n${extraInstructions}\n` : ""}
Верни строго JSON по схеме (items + rationale). Без преамбулы, без markdown.`;
}
