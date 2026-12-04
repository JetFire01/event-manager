// «Кто кому переводит» с учётом отмеченных переводов (раздел «Деньги»).
// Балансы считает calculateFinances (money.ts); здесь — покупки для активностей (их
// money.ts не делит), бензин по правилам fuel.ts (вместо бензина из money.ts) и план переводов.
import { calculateFinances } from "./money.ts";
import { carFuel, fuelShares, splitCents } from "./fuel.ts";

type FinanceEvent = Parameters<typeof calculateFinances>[0];

export interface TransferRecord {
  id: string;
  fromUserId: string;
  toUserId: string;
  amount: number;
}

export interface Person {
  userId: string;
  nickname: string;
  paid: number; // сколько потратил
  share: number; // его доля расходов
  balance: number; // paid − share: плюс — ему должны, минус — должен он
  remaining: number; // то же за вычетом отмеченных переводов
}

export interface PlanRow {
  fromUserId: string;
  toUserId: string;
  amount: number;
  transferId?: string; // есть — перевод уже отмечен
}

export interface Settlement {
  people: Person[];
  totalSpent: number;
  unallocated: number; // как в money.ts: зачислено плательщикам, но никому не начислено (или наоборот)
  pending: PlanRow[]; // ещё надо перевести
  done: PlanRow[]; // отмеченные переводы
}

const round = (v: number) => Math.round(v * 100) / 100;
const EPS = 0.005;
const pairKey = (from: string, to: string) => `${from}→${to}`;

// Как в money.ts: каждый должник платит каждому, кому должны, пропорционально его плюсу.
function proportionalPlan(balances: Map<string, number>): PlanRow[] {
  const creditors = [...balances].filter(([, v]) => v > EPS);
  const totalCredit = creditors.reduce((s, [, v]) => s + v, 0);
  const rows: PlanRow[] = [];
  if (totalCredit <= 0) return rows;
  for (const [from, v] of balances) {
    if (v >= -EPS) continue;
    for (const [to, credit] of creditors) {
      const amount = round(-v * (credit / totalCredit));
      if (amount > 0) rows.push({ fromUserId: from, toUserId: to, amount });
    }
  }
  return rows;
}

function parse(json: string): Record<string, unknown> {
  try {
    const value = JSON.parse(json);
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

// Покупки для активностей: money.ts зачисляет их покупателю (шаг 8), но ни на кого не
// делит. Делим здесь поровну на записавшихся, кто едет; копейки — первым по списку.
// Записавшихся нет — расход остаётся нераспределённым, как плёнка без желающих.
function activityShares(event: FinanceEvent, going: Set<string>): Map<string, number> {
  const shares = new Map<string, number>();
  for (const block of event.blocks) {
    if (block.type !== "activities") continue;
    for (const item of block.items) {
      const cost = parse(item.data).cost;
      if (typeof cost !== "number" || !Number.isFinite(cost) || cost <= 0) continue;
      const people = [...new Set(item.claims.filter((c) => c.claimType === "opt_in").map((c) => c.user.id))].filter(
        (id) => going.has(id)
      );
      if (!people.length) continue;
      const parts = splitCents(cost, people.length);
      people.forEach((id, i) => shares.set(id, (shares.get(id) ?? 0) + parts[i]));
    }
  }
  return shares;
}

export function settle(event: FinanceEvent, transfers: TransferRecord[] = []): Settlement {
  const finances = calculateFinances(event);
  const activities = activityShares(event, new Set(finances.participants.map((f) => f.userId)));
  const fuel = fuelShares(carFuel(event));
  const people: Person[] = finances.participants.map((f) => {
    // f.fuel — бензин по правилам money.ts: возвращаем его и вычитаем долю по fuel.ts.
    const balance = round(f.total + f.fuel - (fuel.get(f.userId) ?? 0) - (activities.get(f.userId) ?? 0));
    return {
      userId: f.userId,
      nickname: f.nickname,
      paid: f.purchases,
      share: round(f.purchases - balance),
      balance,
      remaining: balance,
    };
  });
  // Как в money.ts: сумма балансов — то, что зачислено, но никому не начислено (или наоборот).
  const unallocated = round(people.reduce((s, p) => s + p.balance, 0));
  const balances = new Map(people.map((p) => [p.userId, p.balance]));
  const plan = proportionalPlan(balances);

  const done: PlanRow[] = transfers.map((t) => ({
    fromUserId: t.fromUserId,
    toUserId: t.toUserId,
    amount: round(t.amount),
    transferId: t.id,
  }));
  const sent = new Map<string, number>();
  for (const t of done) {
    const key = pairKey(t.fromUserId, t.toUserId);
    sent.set(key, (sent.get(key) ?? 0) + t.amount);
  }

  // Обычно перевод гасит строку плана — остальные строки не меняются. Если же переводы
  // с планом не сходятся (расходы изменились, перевели больше, кому-то не из плана),
  // остаток считаем заново по балансам за вычетом переведённого.
  const planned = new Map(plan.map((r) => [pairKey(r.fromUserId, r.toUserId), r.amount]));
  const fits = [...sent].every(([key, amount]) => amount <= (planned.get(key) ?? 0) + EPS);

  let pending: PlanRow[];
  if (fits) {
    pending = plan
      .map((r) => ({ ...r, amount: round(r.amount - (sent.get(pairKey(r.fromUserId, r.toUserId)) ?? 0)) }))
      .filter((r) => r.amount > EPS);
  } else {
    const rest = new Map(balances);
    for (const t of done) {
      if (rest.has(t.fromUserId)) rest.set(t.fromUserId, rest.get(t.fromUserId)! + t.amount);
      if (rest.has(t.toUserId)) rest.set(t.toUserId, rest.get(t.toUserId)! - t.amount);
    }
    pending = proportionalPlan(rest);
  }

  const byId = new Map(people.map((p) => [p.userId, p]));
  for (const t of done) {
    const from = byId.get(t.fromUserId);
    const to = byId.get(t.toUserId);
    if (from) from.remaining = round(from.remaining + t.amount);
    if (to) to.remaining = round(to.remaining - t.amount);
  }

  return { people, totalSpent: round(finances.totalSpent), unallocated, pending, done };
}
