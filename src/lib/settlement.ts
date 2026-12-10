// «Кто кому переводит» с учётом отмеченных переводов (раздел «Деньги»).
// Балансы считает calculateFinances (money.ts); здесь — покупки для активностей (их
// money.ts не делит), бензин по правилам fuel.ts (money.ts его не видит) и план переводов.
// Расходы, за которые никто не указан плательщиком, в расчёт не входят (paidOnly).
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

const named = (v: unknown) => typeof v === "string" && v.trim() !== "";

// Указан ли плательщик расхода (cost) или бензина (fuelCost) — неважно, едет ли он.
export function hasPayer(data: Record<string, unknown>, kind: "cost" | "fuel"): boolean {
  return kind === "cost"
    ? named(data.buyerUserId) || named(data.buyerName)
    : named(data.fuelBuyerUserId) || named(data.fuelBuyerName);
}

const isCar = (blockType: string, data: Record<string, unknown>) =>
  blockType === "transport" && data.transportType === "car";

// Копия тусовки для расчёта: у расходов без плательщика цена убрана — пока никто не
// заплатил, делить нечего (иначе их доли начислялись бы всем, а зачислялись никому).
// Бензин машин убран у всех: его считает fuel.ts (withFuel = true — оставить бензин
// машинам с плательщиком, для carFuel).
function paidOnly(event: FinanceEvent, withFuel: boolean): FinanceEvent {
  return {
    ...event,
    blocks: event.blocks.map((block) => ({
      ...block,
      items: block.items.map((item) => {
        const data = parse(item.data);
        const next = { ...data };
        if ("cost" in next && !hasPayer(data, "cost")) delete next.cost;
        if ("fuelCost" in next && isCar(block.type, data) && (!withFuel || !hasPayer(data, "fuel"))) delete next.fuelCost;
        return Object.keys(next).length === Object.keys(data).length ? item : { ...item, data: JSON.stringify(next) };
      }),
    })),
  };
}

// money.ts округляет до копеек долю каждого отдельно, и сумма балансов расходится на
// несколько копеек — «Не сходится» там, где всё распределено. Поэтому money.ts получает
// цены в SCALE раз больше (его расчёт линейный по цене), а до копеек округляем здесь.
const SCALE = 100;
function scaled(event: FinanceEvent): FinanceEvent {
  return {
    ...event,
    blocks: event.blocks.map((block) => ({
      ...block,
      items: block.items.map((item) => {
        const data = parse(item.data);
        return typeof data.cost === "number"
          ? { ...item, data: JSON.stringify({ ...data, cost: data.cost * SCALE }) }
          : item;
      }),
    })),
  };
}

// Округляет до копеек так, что сумма округлённых равна округлённой сумме: недостающие
// копейки — тем, у кого отброшенная часть больше (при равенстве — первым по списку).
function roundKeepingSum(values: number[]): number[] {
  const cents = values.map((v) => Math.round(v * 10000) / 100);
  const target = Math.round(cents.reduce((s, c) => s + c, 0));
  const out = cents.map((c) => Math.floor(c));
  let rest = target - out.reduce((s, c) => s + c, 0);
  // Отброшенная часть — в сотых копейки, целым числом: без шума плавающей точки.
  const cut = cents.map((c, i) => Math.round((c - out[i]) * 100));
  const order = cents.map((_, i) => i).sort((a, b) => cut[b] - cut[a]);
  for (const i of order) {
    if (rest <= 0) break;
    out[i] += 1;
    rest -= 1;
  }
  return out.map((c) => c / 100);
}

// Цены активностей и ночлега: money.ts зачисляет их покупателю (шаг 8), но ни на кого не
// делит. Делим здесь поровну на записавшихся в активность / живущих в ночлеге, кто едет;
// копейки — первым по списку. Таких нет — расход остаётся нераспределённым, как плёнка без желающих.
export const SHARED_BY_CLAIM: Record<string, string> = { activities: "opt_in", tent: "book_spot" };

function claimShares(event: FinanceEvent, going: Set<string>): Map<string, number> {
  const shares = new Map<string, number>();
  for (const block of event.blocks) {
    const claimType = SHARED_BY_CLAIM[block.type];
    if (!claimType) continue;
    for (const item of block.items) {
      const cost = parse(item.data).cost;
      if (typeof cost !== "number" || !Number.isFinite(cost) || cost <= 0) continue;
      const people = [...new Set(item.claims.filter((c) => c.claimType === claimType).map((c) => c.user.id))].filter(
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
  const base = paidOnly(event, false);
  const finances = calculateFinances(scaled(base));
  const shared = claimShares(base, new Set(finances.participants.map((f) => f.userId)));
  const cars = carFuel(paidOnly(event, true));
  const fuel = fuelShares(cars);
  // Бензин зачисляем водителю здесь же: так он округляется один раз, в копейках.
  const fuelPaid = new Map<string, number>();
  for (const car of cars) {
    if (car.driverId) fuelPaid.set(car.driverId, (fuelPaid.get(car.driverId) ?? 0) + car.amount);
  }
  const exact = finances.participants.map(
    (f) =>
      f.total / SCALE + (fuelPaid.get(f.userId) ?? 0) - (fuel.get(f.userId) ?? 0) - (shared.get(f.userId) ?? 0)
  );
  const rounded = roundKeepingSum(exact);
  const people: Person[] = finances.participants.map((f, i) => {
    const paid = round(f.purchases / SCALE + (fuelPaid.get(f.userId) ?? 0));
    const balance = rounded[i];
    return {
      userId: f.userId,
      nickname: f.nickname,
      paid,
      share: round(paid - balance),
      balance,
      remaining: balance,
    };
  });
  // Сумма балансов — то, что зачислено, но никому не начислено (или наоборот).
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

  const totalSpent = round(finances.totalSpent / SCALE + [...fuelPaid.values()].reduce((s, v) => s + v, 0));
  return { people, totalSpent, unallocated, pending, done };
}
