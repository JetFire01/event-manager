// Раздел «Активности»: мероприятия блока activities, кто идёт. Только чтение.
// Цена — то, что кто-то потратил для активности; в «Деньгах» она делится на записавшихся
// (src/lib/settlement.ts).
interface Claim {
  id: string;
  claimType: string;
  user: { id: string; nickname: string };
}
interface Item {
  id: string;
  name: string;
  data: string;
  claims: Claim[];
}
export interface ActivitiesEvent {
  blocks: { id: string; type: string; items: Item[] }[];
}

export interface Activity {
  id: string;
  blockId: string;
  name: string;
  notes: string;
  date: string; // YYYY-MM-DD или ""
  time: string; // «10:00», «весь день», «вечер»
  deadline: string; // запись до, YYYY-MM-DD или ""
  seats: number; // 0 — без ограничения
  cost: number; // потрачено на активность, 0 — ничего
  going: { claimId: string; userId: string; nickname: string }[];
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
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
const day = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? str(v) : "");

export function activities(event: ActivitiesEvent): Activity[] {
  const list = event.blocks
    .filter((b) => b.type === "activities")
    .flatMap((b) =>
      b.items.map((item) => {
        const data = parse(item.data);
        return {
          id: item.id,
          blockId: b.id,
          name: item.name,
          notes: str(data.notes),
          date: day(data.date),
          time: str(data.time),
          deadline: day(data.deadline),
          seats: Math.round(num(data.totalSeats)),
          cost: num(data.cost),
          going: item.claims
            .filter((c) => c.claimType === "opt_in")
            .map((c) => ({ claimId: c.id, userId: c.user.id, nickname: c.user.nickname })),
          data,
        };
      })
    );
  // По дате и времени; без даты — в конце, в порядке добавления.
  return list
    .map((a, i) => ({ a, i }))
    .sort((x, y) => {
      if (!x.a.date || !y.a.date) return (x.a.date ? 0 : 1) - (y.a.date ? 0 : 1) || x.i - y.i;
      return x.a.date.localeCompare(y.a.date) || x.a.time.localeCompare(y.a.time) || x.i - y.i;
    })
    .map(({ a }) => a);
}
