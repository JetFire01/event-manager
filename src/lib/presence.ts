// Раздел «Даты»: кто на месте в каждый день поездки. Даты — строки YYYY-MM-DD.
// Едущий без своих дат в опроснике считается на месте все дни тусовки.

interface Participant {
  attending: string;
  user: { id: string; nickname: string };
  surveyResponses: { blockId: string; response: string }[];
}
interface Block {
  id: string;
  type: string;
  config: string;
}
export interface PresenceEvent {
  startDate?: string | null;
  endDate?: string | null;
  blocks: Block[];
  participants: Participant[];
}

export interface PresenceDay {
  date: string;
  present: string[]; // ники
  arriving: string[];
  leaving: string[];
  staying: number; // ночуют с этого дня на следующий
}

export interface Presence {
  start: string;
  end: string;
  going: number; // всего едущих
  days: PresenceDay[];
  allDays: number; // на месте все дни
}

function parse(json: string): Record<string, unknown> {
  try {
    const value = JSON.parse(json);
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : "");

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function eventDates(event: PresenceEvent): { start: string; end: string } | null {
  const block = event.blocks.find((b) => b.type === "date_place");
  const config = block ? parse(block.config) : {};
  const start = day(config.startDate) || day(event.startDate);
  if (!start) return null;
  const end = day(config.endDate) || day(event.endDate) || start;
  return { start, end: end < start ? start : end };
}

export function buildPresence(event: PresenceEvent): Presence | null {
  const range = eventDates(event);
  if (!range) return null;
  const { start, end } = range;
  const block = event.blocks.find((b) => b.type === "date_place");

  const people = event.participants
    .filter((p) => p.attending === "yes")
    .map((p) => {
      const response = block && p.surveyResponses.find((r) => r.blockId === block.id);
      const answer = response ? parse(response.response) : {};
      let from = day(answer.startDate) || start;
      let to = day(answer.endDate) || end;
      if (from < start) from = start;
      if (to > end) to = end;
      if (to < from) to = from;
      return { name: p.user.nickname, from, to };
    });

  const days: PresenceDay[] = [];
  // Не больше года: защита от опечатки в датах.
  for (let date = start, i = 0; date <= end && i < 366; date = addDays(date, 1), i++) {
    days.push({
      date,
      present: people.filter((p) => p.from <= date && date <= p.to).map((p) => p.name),
      arriving: people.filter((p) => p.from === date).map((p) => p.name),
      leaving: people.filter((p) => p.to === date).map((p) => p.name),
      staying: people.filter((p) => p.from <= date && date < p.to).length,
    });
  }

  return {
    start,
    end,
    going: people.length,
    days,
    allDays: people.filter((p) => p.from === start && p.to === end).length,
  };
}
