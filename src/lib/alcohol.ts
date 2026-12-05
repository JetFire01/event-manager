// «Пью / Не пью» у напитков. Источник — ответ на вопрос про алкоголь из опросника
// ({ preference, types }), по нему же money.ts делит цену напитка:
//   «Всё» (all) — пьёт всё; «Не пью» (none) — ничего; «Пью только…» (only) — напитки из types.
// Отметка в разделе «Еда и покупки» меняет этот же ответ, поэтому опросник и раздел не расходятся.
// В types — названия напитков: при переименовании и удалении напитка ответы правятся на сервере.

export type AlcoholResponse = Record<string, unknown>;

const ALL = ["all", "Всё"];
const NONE = ["none", "Не пью"];
const ONLY = ["only", "Пью только..."];

function types(response: AlcoholResponse): string[] {
  return Array.isArray(response.types) ? response.types.filter((t): t is string => typeof t === "string") : [];
}

// Как в money.ts. null — человек ещё не отвечал.
export function drinks(response: AlcoholResponse | undefined, name: string): boolean | null {
  const preference = response?.preference;
  if (typeof preference !== "string") return null;
  if (ALL.includes(preference)) return true;
  if (NONE.includes(preference)) return false;
  if (ONLY.includes(preference)) return types(response!).includes(name);
  return null;
}

// Новый ответ после нажатия «Пью» / «Не пью» у напитка name. names — все напитки блока.
// Было «Всё», а один напиток — «Не пью»: ответ становится «Пью только…» с остальными.
export function setDrinks(
  response: AlcoholResponse | undefined,
  names: string[],
  name: string,
  value: boolean
): AlcoholResponse {
  const current = response ?? {};
  if (drinks(current, name) === value) return current;
  const preference = current.preference as string;
  const chosen = ALL.includes(preference) ? names : ONLY.includes(preference) ? types(current) : [];
  const next = value ? [...chosen.filter((n) => n !== name), name] : chosen.filter((n) => n !== name);
  return { ...current, preference: "only", types: next };
}

// Напиток переименовали — кто его выбрал, выбрал и новое название. null — менять нечего.
export function renameDrink(response: AlcoholResponse, from: string, to: string): AlcoholResponse | null {
  const list = types(response);
  if (from === to || !list.includes(from)) return null;
  return { ...response, types: [...new Set(list.map((n) => (n === from ? to : n)))] };
}

// Напиток удалили — убираем его из выбора, чтобы новый с тем же названием начинался с чистого листа.
export function forgetDrink(response: AlcoholResponse, name: string): AlcoholResponse | null {
  const list = types(response);
  if (!list.includes(name)) return null;
  return { ...response, types: list.filter((n) => n !== name) };
}

// Названия напитков сравниваем без учёта регистра и пробелов по краям.
export const drinkKey = (name: string) => name.trim().toLocaleLowerCase("ru");
