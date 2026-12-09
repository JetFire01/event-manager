type SeatData = { transportType?: string; totalSeats?: number };

// Сколько человек помещается в машину. Водителя автоматически не сажаем: кто
// зарегистрировал машину или платит за бензин, записывается сам, как все.
export function carSeats(data: SeatData): number {
  return data.totalSeats || 4;
}

export function tentSpots(data: SeatData): number {
  return data.totalSeats || 2;
}

export type Direction = "there" | "back";

// Запись на обратную дорогу у транспорта «туда и обратно».
export const BACK_SEAT = "book_seat_back";

export interface SeatLeg {
  direction: Direction;
  claimType: string; // какой заявкой записываются на эту сторону
  date: string;
  time: string;
  place: string;
}

const text = (v: unknown) => (typeof v === "string" ? v : "");

// Стороны, в которые едет транспорт. «Туда и обратно» (direction: "both") регистрируют
// один раз, но записываются на каждую сторону отдельно: туда — book_seat, обратно —
// book_seat_back; у обратной дороги свои день, время и место (backDate, backTime, backPlace).
export function seatLegs(data: Record<string, unknown>): SeatLeg[] {
  const there = { date: text(data.departureDate), time: text(data.startTime), place: text(data.startPlace) };
  if (data.direction === "both") {
    return [
      { direction: "there", claimType: "book_seat", ...there },
      {
        direction: "back",
        claimType: BACK_SEAT,
        date: text(data.backDate),
        time: text(data.backTime),
        place: text(data.backPlace),
      },
    ];
  }
  return [{ direction: data.direction === "back" ? "back" : "there", claimType: "book_seat", ...there }];
}

// В какую сторону ведёт заявка на место; null — не заявка на место у этого транспорта.
export function seatDirection(data: Record<string, unknown>, claimType: string): Direction | null {
  return seatLegs(data).find((leg) => leg.claimType === claimType)?.direction ?? null;
}

// Предел заявок такого типа на позицию; null — без ограничения.
export function claimLimit(
  blockType: string,
  claimType: string,
  data: SeatData
): number | null {
  if (
    blockType === "transport" &&
    (claimType === "book_seat" || claimType === BACK_SEAT) &&
    data.transportType === "car"
  ) {
    return carSeats(data);
  }
  if (blockType === "tent" && claimType === "book_spot") return tentSpots(data);
  return null;
}
