// Бензин машин. Делится на тех, кто едет в эту сторону, вместе с водителем (водитель —
// тот, кто платил за бензин). У «туда и обратно» сумма вводится один раз и делится
// пополам: половина — на едущих туда, половина — на едущих обратно. Копейки — первым
// по списку (водитель, затем записавшиеся по порядку).
// money.ts считает бензин по старым правилам; settlement.ts заменяет его долю этой.
import { type calculateFinances } from "./money.ts";
import { seatLegs, type Direction } from "./seats.ts";

type FinanceEvent = Parameters<typeof calculateFinances>[0];

export interface FuelLeg {
  direction: Direction;
  amount: number;
  riders: string[]; // userId тех, кто едет (и едет на тусовку), водитель первым
}

export interface CarFuel {
  itemId: string;
  name: string;
  amount: number;
  driverId: string; // "" — плательщик не указан или не едет
  roundTrip: boolean;
  legs: FuelLeg[];
}

function parse(json: string): Record<string, unknown> {
  try {
    const value = JSON.parse(json);
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

// Делит сумму в копейках на n частей; лишние копейки — первым.
export function splitCents(amount: number, n: number): number[] {
  const cents = Math.round(amount * 100);
  const base = Math.floor(cents / n);
  return Array.from({ length: n }, (_, i) => (base + (i < cents - base * n ? 1 : 0)) / 100);
}

export function carFuel(event: FinanceEvent): CarFuel[] {
  const attendees = event.participants.filter((p) => p.attending === "yes");
  const going = new Set(attendees.map((p) => p.user.id));
  const cars: CarFuel[] = [];
  for (const block of event.blocks) {
    if (block.type !== "transport") continue;
    for (const item of block.items) {
      const data = parse(item.data);
      const amount = data.fuelCost;
      if (data.transportType !== "car" || typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
        continue;
      }
      // Плательщик как в money.ts: по userId, у старых записей — по нику.
      const driver =
        typeof data.fuelBuyerUserId === "string" && data.fuelBuyerUserId
          ? attendees.find((a) => a.user.id === data.fuelBuyerUserId)
          : typeof data.fuelBuyerName === "string" && data.fuelBuyerName
            ? attendees.find((a) => a.user.nickname === data.fuelBuyerName)
            : undefined;
      const driverId = driver?.user.id ?? "";
      const legs = seatLegs(data);
      const halves = splitCents(amount, legs.length);
      cars.push({
        itemId: item.id,
        name: item.name,
        amount,
        driverId,
        roundTrip: legs.length > 1,
        legs: legs.map((leg, i) => ({
          direction: leg.direction,
          amount: halves[i],
          riders: [
            ...new Set([
              ...(driverId ? [driverId] : []),
              ...item.claims.filter((c) => c.claimType === leg.claimType && going.has(c.user.id)).map((c) => c.user.id),
            ]),
          ],
        })),
      });
    }
  }
  return cars;
}

// Доля бензина каждого. Сторона, в которую никто не едет, остаётся нераспределённой.
export function fuelShares(cars: CarFuel[]): Map<string, number> {
  const shares = new Map<string, number>();
  for (const car of cars) {
    for (const leg of car.legs) {
      if (!leg.riders.length) continue;
      const parts = splitCents(leg.amount, leg.riders.length);
      leg.riders.forEach((id, i) => shares.set(id, (shares.get(id) ?? 0) + parts[i]));
    }
  }
  return shares;
}
