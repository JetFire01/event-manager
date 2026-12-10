// Раздел «Деньги»: список расходов и на кого каждый делится — по тем же правилам,
// что и settle (settlement.ts). Только чтение.
import { calculateFinances } from "./money.ts";
import { carFuel } from "./fuel.ts";
import { hasPayer, SHARED_BY_CLAIM } from "./settlement.ts";

type FinanceEvent = Parameters<typeof calculateFinances>[0];

export type SplitKind =
  | "byDays" // еда: на всех, кто едет, пропорционально дням
  | "all" // покупные вещи: поровну на всех, кто едет
  | "drinkers" // алкоголь: на тех, кто пьёт этот напиток
  | "optIn" // активности, пиротехника, плёнка: на записавшихся; ночлег — на живущих
  | "car" // бензин машины в одну сторону: на записавшихся в машину (fuel.ts)
  | "roundTrip" // бензин «туда и обратно»: пополам на едущих туда и на едущих обратно
  | "none"; // в расчёте ни на кого не делится (в том числе — плательщик не указан)

export interface Expense {
  id: string;
  name: string;
  amount: number;
  payer: string; // ник; "" — плательщик не указан или не едет
  split: SplitKind;
  count: number; // на скольких делим (для optIn и car; у roundTrip — туда)
  countBack?: number; // roundTrip: на скольких делим обратную половину
}

function parse(json: string): Record<string, unknown> {
  try {
    const value = JSON.parse(json);
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}
const cost = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

export function expenses(event: FinanceEvent): Expense[] {
  const attendees = event.participants.filter((p) => p.attending === "yes");
  const going = new Set(attendees.map((p) => p.user.id));
  // Плательщик как в money.ts: по userId, у старых записей — по нику; только из тех, кто едет.
  const findPayer = (id: unknown, name: unknown) =>
    typeof id === "string" && id
      ? attendees.find((a) => a.user.id === id)
      : typeof name === "string" && name
        ? attendees.find((a) => a.user.nickname === name)
        : undefined;
  const payer = (id: unknown, name: unknown) => findPayer(id, name)?.user.nickname ?? "";

  const list: Expense[] = [];
  for (const block of event.blocks) {
    for (const item of block.items) {
      const data = parse(item.data);
      const amount = cost(data.cost);
      if (amount) {
        let split: SplitKind = "none";
        let count = 0;
        if (["food", "day_food", "custom"].includes(block.type)) split = "byDays";
        else if (block.type === "equipment" && data.itemMode === "buy") split = "all";
        else if (block.type === "alcohol") split = "drinkers";
        else if (SHARED_BY_CLAIM[block.type]) {
          // Активности и ночлег делит settlement.ts: на записавшихся / живущих, кто едет.
          const claimType = SHARED_BY_CLAIM[block.type];
          count = new Set(
            item.claims.filter((c) => c.claimType === claimType && going.has(c.user.id)).map((c) => c.user.id)
          ).size;
          split = "optIn";
        } else if (block.type === "pyrotechnics" || block.type === "film") {
          count = item.claims.filter((c) => c.claimType === "opt_in" && going.has(c.user.id)).length;
          split = "optIn";
        }
        if (split === "all" || split === "byDays") count = attendees.length;
        // Никто не указан плательщиком — в расчёт не входит (settle).
        if (!hasPayer(data, "cost")) {
          split = "none";
          count = 0;
        }
        list.push({
          id: item.id,
          name: item.name,
          amount,
          payer: payer(data.buyerUserId, data.buyerName),
          split,
          count,
        });
      }

    }
  }

  const nickname = new Map(attendees.map((a) => [a.user.id, a.user.nickname]));
  const fuelPayer = new Set(
    event.blocks.flatMap((b) => b.items.filter((i) => hasPayer(parse(i.data), "fuel")).map((i) => i.id))
  );
  for (const car of carFuel(event)) {
    if (!fuelPayer.has(car.itemId)) {
      list.push({ id: `${car.itemId}:fuel`, name: car.name, amount: car.amount, payer: "", split: "none", count: 0 });
      continue;
    }
    list.push({
      id: `${car.itemId}:fuel`,
      name: car.name,
      amount: car.amount,
      payer: nickname.get(car.driverId) ?? "",
      split: car.roundTrip ? "roundTrip" : "car",
      count: car.legs[0].riders.length,
      ...(car.roundTrip ? { countBack: car.legs[1].riders.length } : {}),
    });
  }
  return list.sort((a, b) => b.amount - a.amount);
}
