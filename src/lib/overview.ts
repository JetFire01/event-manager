// Раздел «Обзор»: всё про текущего участника, собранное из остальных разделов.
// Только чтение: деньги считает settle (calculateFinances + отмеченные переводы),
// здесь их лишь раскладываем по строкам.
import { settle, type TransferRecord } from "./settlement.ts";
import { passengerSeats, seatLegs, tentSpots } from "./seats.ts";

interface Claim {
  claimType: string;
  user: { id: string; nickname: string };
}
interface Item {
  id: string;
  name: string;
  data: string;
  claims: (Claim & { id: string })[];
}
interface Block {
  id: string;
  type: string;
  title: string;
  config: string;
  items: Item[];
}
interface Participant {
  id: string;
  userId: string;
  attending: string;
  user: { id: string; nickname: string };
  surveyResponses: { blockId: string; response: string }[];
}
export interface OverviewEvent {
  startDate?: string | null;
  endDate?: string | null;
  blocks: Block[];
  participants: Participant[];
  transfers?: TransferRecord[];
}

type Data = Record<string, unknown>;

function parse(json: string): Data {
  try {
    const value = JSON.parse(json);
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const day = (v: unknown) => str(v).slice(0, 10);

// Покупатель — как в money.ts: по userId, у старых записей без userId — по нику.
function isMe(userId: unknown, name: unknown, me: { id: string; nickname: string }) {
  if (str(userId)) return userId === me.id;
  return !!str(name) && name === me.nickname;
}

export interface OverviewRide {
  name: string;
  driving: boolean; // сам за рулём этой машины
  companions: string[]; // остальные в машине: водитель и пассажиры
  seats: { taken: number; total: number } | null; // только у машин
  departureDate: string;
}

export interface OverviewTent {
  name: string;
  neighbours: string[];
  spots: { taken: number; total: number };
}

export interface OverviewPurchase {
  name: string;
  blockType: string;
  blockTitle: string;
  quantity: string;
  cost: number;
  fuel: boolean;
}

export interface OverviewActivity {
  name: string;
  blockType: string;
  blockTitle: string;
  costPerPerson: number;
}

export interface OverviewData {
  attending: "yes" | "no" | "unknown";
  dates: { start: string; end: string } | null;
  selfTravel: boolean;
  ride: OverviewRide | null;
  tent: OverviewTent | null;
  bring: { name: string; quantity: string }[];
  buy: OverviewPurchase[];
  activities: OverviewActivity[];
  otherActivities: number;
  money: {
    balance: number;
    paid: number;
    share: number;
    iOwe: { to: string; amount: number }[];
    owedToMe: { from: string; amount: number }[];
  } | null; // null — не едет, в расчёте не участвует
}

export function buildOverview(event: OverviewEvent, userId: string): OverviewData | null {
  const self = event.participants.find((p) => p.userId === userId);
  if (!self) return null;
  const me = self.user;
  const answer = (type: string) => {
    const block = event.blocks.find((b) => b.type === type);
    const response = block && self.surveyResponses.find((r) => r.blockId === block.id);
    return response ? parse(response.response) : {};
  };
  const itemsOf = (...types: string[]) =>
    event.blocks
      .filter((b) => types.includes(b.type))
      .flatMap((b) => b.items.map((item) => ({ block: b, item, data: parse(item.data) })));
  const claimers = (item: Item, claimType: string) =>
    item.claims.filter((c) => c.claimType === claimType).map((c) => c.user);
  const nicknameById = (id: unknown) =>
    event.participants.find((p) => p.user.id === id)?.user.nickname;

  // Даты: свои из опросника, иначе даты тусовки из раздела «Даты», иначе из самой тусовки.
  const datePlace = event.blocks.find((b) => b.type === "date_place");
  const config = datePlace ? parse(datePlace.config) : {};
  const mine = answer("date_place");
  const start = day(mine.startDate) || day(config.startDate) || day(event.startDate);
  const end = day(mine.endDate) || day(config.endDate) || day(event.endDate) || start;
  const dates = start ? { start, end: end < start ? start : end } : null;

  // Дорога: место в машине или своя машина (водитель — тот, кто платит за бензин).
  let ride: OverviewRide | null = null;
  for (const { item, data } of itemsOf("transport")) {
    const isCar = data.transportType === "car";
    const driving = isCar && isMe(data.fuelBuyerUserId, data.fuelBuyerName, me);
    // У «туда и обратно» своя запись на каждую сторону: берём ту, где есть я (водителю — «туда»).
    const legs = seatLegs(data);
    const leg = legs.find((l) => claimers(item, l.claimType).some((u) => u.id === me.id)) ?? (driving ? legs[0] : null);
    if (!leg) continue;
    const passengers = claimers(item, leg.claimType);
    const driverName = isCar
      ? nicknameById(data.fuelBuyerUserId) || str(data.fuelBuyerName)
      : "";
    const companions = [
      ...(driverName && !driving ? [driverName] : []),
      ...passengers.filter((u) => u.id !== me.id).map((u) => u.nickname),
    ];
    ride = {
      name: item.name,
      driving,
      companions,
      seats: isCar ? { taken: passengers.length, total: passengerSeats(data) } : null,
      departureDate: day(leg.date),
    };
    break;
  }
  const selfTravel = !ride && answer("transport").mode === "self";

  let tent: OverviewTent | null = null;
  for (const { item, data } of itemsOf("tent")) {
    const living = claimers(item, "book_spot");
    if (!living.some((u) => u.id === me.id)) continue;
    tent = {
      name: item.name,
      neighbours: living.filter((u) => u.id !== me.id).map((u) => u.nickname),
      spots: { taken: living.length, total: tentSpots(data) },
    };
    break;
  }

  const bring = itemsOf("equipment")
    .filter(({ item }) => claimers(item, "bring").some((u) => u.id === me.id))
    .map(({ item, data }) => ({ name: item.name, quantity: str(data.quantity) }));

  const buy: OverviewPurchase[] = [];
  for (const block of event.blocks) {
    for (const item of block.items) {
      const data = parse(item.data);
      const base = { name: item.name, blockType: block.type, blockTitle: block.title };
      if (isMe(data.buyerUserId, data.buyerName, me)) {
        buy.push({ ...base, quantity: str(data.quantity), cost: num(data.cost), fuel: false });
      }
      if (num(data.fuelCost) && isMe(data.fuelBuyerUserId, data.fuelBuyerName, me)) {
        buy.push({ ...base, quantity: "", cost: num(data.fuelCost), fuel: true });
      }
    }
  }

  const activities: OverviewActivity[] = [];
  let otherActivities = 0;
  for (const { block, item, data } of itemsOf("activities", "film", "pyrotechnics")) {
    const going = claimers(item, "opt_in");
    if (!going.some((u) => u.id === me.id)) {
      otherActivities++;
      continue;
    }
    activities.push({
      name: item.name,
      blockType: block.type,
      blockTitle: block.title,
      costPerPerson: num(data.cost) / going.length,
    });
  }

  let money: OverviewData["money"] = null;
  const plan = settle(event, event.transfers ?? []);
  const myMoney = plan.people.find((p) => p.userId === me.id);
  if (myMoney) {
    const name = (id: string) => plan.people.find((p) => p.userId === id)?.nickname ?? "";
    money = {
      balance: myMoney.remaining,
      paid: myMoney.paid,
      share: myMoney.share,
      iOwe: plan.pending.filter((r) => r.fromUserId === me.id).map((r) => ({ to: name(r.toUserId), amount: r.amount })),
      owedToMe: plan.pending
        .filter((r) => r.toUserId === me.id)
        .map((r) => ({ from: name(r.fromUserId), amount: r.amount })),
    };
  }

  const attending = self.attending === "yes" || self.attending === "no" ? self.attending : "unknown";
  return { attending, dates, selfTravel, ride, tent, bring, buy, activities, otherActivities, money };
}

// Сумма без валюты (в приложении её нет): «38», «12.5», «−7.25».
export function formatAmount(value: number): string {
  const rounded = Math.round(Math.abs(value) * 100) / 100;
  const text = rounded.toFixed(2).replace(/\.?0+$/, "");
  return value < 0 && rounded > 0 ? `−${text}` : text;
}

// «6–26 июля», «30 июня – 2 июля», «6 июля». Даты в формате YYYY-MM-DD.
export function formatDateRange(start: string, end: string, lang: "ru" | "en"): string {
  const format = new Intl.DateTimeFormat(lang === "ru" ? "ru-RU" : "en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
  const a = new Date(`${start}T00:00:00Z`);
  const b = new Date(`${end}T00:00:00Z`);
  if (Number.isNaN(a.getTime())) return "";
  if (Number.isNaN(b.getTime()) || start === end) return format.format(a);
  return format.formatRange(a, b);
}
