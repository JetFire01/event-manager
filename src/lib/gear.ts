// Раздел «Вещи»: сколько нужно, сколько уже везут, кто. Только чтение.
// Кто сколько везёт — в Claim.data.count заявки «bring» (по умолчанию 1).
import { isBought } from "./items.ts";

interface Claim {
  id: string;
  claimType: string;
  data: string;
  user: { id: string; nickname: string };
}
interface Item {
  id: string;
  name: string;
  data: string;
  claims: Claim[];
}
export interface GearEvent {
  blocks: { id: string; type: string; items: Item[] }[];
  participants: { user: { id: string; nickname: string } }[];
}

export interface Gear {
  id: string;
  blockId: string;
  name: string;
  category: string;
  buy: boolean;
  forEveryone: boolean;
  needed: number;
  have: number;
  bringers: { claimId: string; userId: string; nickname: string; count: number }[];
  buyer: string; // ник покупающего
  buyerId: string;
  bought: boolean; // вещь «купить» уже куплена (isBought)
  notes: string;
  data: Record<string, unknown>;
}

function parse(json: string): Record<string, unknown> {
  try {
    const value = JSON.parse(json);
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

// «8», «8 шт», «2 л» → 8, 2; пусто или без числа — 1.
export function neededCount(quantity: unknown): number {
  const match = str(quantity).match(/\d+/);
  const n = match ? parseInt(match[0], 10) : 1;
  return n > 0 ? Math.min(n, 9999) : 1;
}

export function claimCount(data: string): number {
  const n = parse(data).count;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : 1;
}

export function gearList(event: GearEvent): Gear[] {
  const names = new Map(event.participants.map((p) => [p.user.id, p.user.nickname]));
  return event.blocks
    .filter((b) => b.type === "equipment")
    .flatMap((b) =>
      b.items.map((item) => {
        const data = parse(item.data);
        const bringers = item.claims
          .filter((c) => c.claimType === "bring")
          .map((c) => ({ claimId: c.id, userId: c.user.id, nickname: c.user.nickname, count: claimCount(c.data) }));
        const needed = neededCount(data.quantity);
        const buy = data.itemMode === "buy";
        const buyerId = str(data.buyerUserId);
        const buyer = names.get(buyerId) || str(data.buyerName);
        const bought = buy && isBought(data);
        let have = bringers.reduce((s, b) => s + b.count, 0);
        // Купленное считается привезённым целиком.
        if (bought) have = Math.max(have, needed);
        return {
          id: item.id,
          blockId: b.id,
          name: item.name,
          category: str(data.category).trim(),
          buy,
          forEveryone: data.forEveryone === true,
          needed,
          have,
          bringers,
          buyer,
          buyerId,
          bought,
          notes: str(data.notes),
          data,
        };
      })
    );
}

// Группы по категориям в порядке первого появления; без категории — в конце.
export function byCategory(list: Gear[]): { category: string; items: Gear[] }[] {
  const groups = new Map<string, Gear[]>();
  for (const g of list) groups.set(g.category, [...(groups.get(g.category) ?? []), g]);
  return [...groups]
    .sort(([a], [b]) => (a === "" ? 1 : 0) - (b === "" ? 1 : 0))
    .map(([category, items]) => ({ category, items }));
}
