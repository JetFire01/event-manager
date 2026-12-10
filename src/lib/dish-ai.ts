// Продукты на одного человека для блюд, которых нет в справочнике блюд, — от ИИ (Gemini).
// Для «Списка покупок на один день». В справочник ответ не записывается; чтобы не спрашивать
// ИИ на каждое открытие дня, ответы хранятся в памяти сервера сутки.
import { callGemini } from "@/lib/gemini";
import { cleanIngredients, type DishIngredient } from "@/lib/dishes";
import { nameKey } from "@/lib/day-shopping";

const TTL_MS = 24 * 60 * 60 * 1000;
const cache = new Map<string, { at: number; ingredients: DishIngredient[] }>();

const SCHEMA = {
  type: "object",
  properties: {
    dishes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string", description: "Название блюда точно как в запросе" },
          ingredients: {
            type: "array",
            items: {
              type: "object",
              properties: {
                product: { type: "string", description: "Продукт, по-русски" },
                quantity: { type: "number", description: "Сколько нужно на одного человека" },
                unit: { type: "string", enum: ["г", "шт", "мл"] },
              },
              required: ["product", "quantity", "unit"],
            },
          },
        },
        required: ["name", "ingredients"],
      },
    },
  },
  required: ["dishes"],
};

function prompt(names: string[]): string {
  return [
    "Ты помогаешь компании друзей закупить продукты для поездки.",
    "Для каждого блюда ниже перечисли продукты, которые нужно купить, и сколько их нужно на ОДНОГО человека",
    "на один приём пищи. Единицы — только г, шт или мл. Соль, специи и масло не включай, если их нужно меньше 5 г.",
    "Блюда:",
    ...names.map((n) => `- ${n}`),
  ].join("\n");
}

// Возвращает найденные рецепты (ключ — `nameKey` названия). Ключа нет или ИИ не ответил —
// у блюда нет рецепта, вызывающий покажет его как «не удалось посчитать».
export async function aiRecipes(names: string[]): Promise<Map<string, DishIngredient[]>> {
  const result = new Map<string, DishIngredient[]>();
  const now = Date.now();
  const ask: string[] = [];
  for (const name of names) {
    const key = nameKey(name);
    const hit = cache.get(key);
    if (hit && now - hit.at < TTL_MS) result.set(key, hit.ingredients);
    else if (!ask.some((n) => nameKey(n) === key)) ask.push(name);
  }
  if (!ask.length || !process.env.GEMINI_API_KEY) return result;

  try {
    const raw = await callGemini({ prompt: prompt(ask), responseSchema: SCHEMA, temperature: 0.2 });
    const parsed = JSON.parse(raw) as { dishes?: { name?: unknown; ingredients?: unknown }[] };
    const answers = Array.isArray(parsed.dishes) ? parsed.dishes : [];
    ask.forEach((name, i) => {
      const key = nameKey(name);
      // Сначала по названию; если ИИ его переиначил — по порядку.
      const answer =
        answers.find((a) => typeof a?.name === "string" && nameKey(a.name) === key) ??
        (answers.length === ask.length ? answers[i] : undefined);
      const ingredients = cleanIngredients(answer?.ingredients);
      if (!ingredients?.length) return;
      cache.set(key, { at: now, ingredients });
      result.set(key, ingredients);
    });
  } catch (err) {
    console.error("[day-shopping] ИИ не ответил", err);
  }
  return result;
}
