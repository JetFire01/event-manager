// Общие разборщики данных позиций (BlockItem.data) для разделов вкладки «Событие».

type Person = { user: { id: string; nickname: string } };
export type ItemData = Record<string, unknown>;

export const str = (v: unknown) => (typeof v === "string" ? v : "");
export const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
export const numText = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? String(v) : "");

// «12,5» → 12.5; пусто или мусор — undefined (поле не сохраняется).
export function toNumber(text: string): number | undefined {
  const value = parseFloat(text.replace(",", ".").trim());
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

// Плательщик как в money.ts: по userId, у старых записей — по нику.
export function payerId(people: Person[], id: unknown, name: unknown): string {
  if (str(id) && people.some((p) => p.user.id === id)) return id as string;
  const byName = str(name) && people.find((p) => p.user.nickname === name);
  return byName ? byName.user.id : "";
}

export function payerName(people: Person[], id: unknown, name: unknown): string {
  return people.find((p) => p.user.id === id)?.user.nickname || str(name);
}

// Записывает плательщика: id и снимок ника. Ничего не выбрано, а старая запись хранила
// плательщика не из участников, — оставляет прежнее, чтобы правка не стёрла деньги.
export function withPayer(
  data: ItemData,
  people: Person[],
  selectedId: string,
  idKey: "buyerUserId" | "fuelBuyerUserId",
  nameKey: "buyerName" | "fuelBuyerName",
  initial: ItemData
): ItemData {
  const next = { ...data };
  delete next[idKey];
  delete next[nameKey];
  const selected = people.find((p) => p.user.id === selectedId);
  if (selected) {
    next[idKey] = selected.user.id;
    next[nameKey] = selected.user.nickname;
  } else if (!payerId(people, initial[idKey], initial[nameKey]) && str(initial[nameKey])) {
    next[nameKey] = initial[nameKey];
    if (str(initial[idKey])) next[idKey] = initial[idKey];
  }
  return next;
}

// Убирает пустые строки и undefined, остальное оставляет как есть.
export function compact(data: ItemData): ItemData {
  return Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined && v !== ""));
}

// «Куплено» у покупки, напитка или вещи «купить»: отметка `bought`. Снятая отметка — `false`,
// цена при этом остаётся. Без отметки (старые позиции, новая позиция с ценой) вписанная цена
// значит «куплено».
export function isBought(data: ItemData): boolean {
  if (typeof data.bought === "boolean") return data.bought;
  return num(data.cost) > 0;
}
