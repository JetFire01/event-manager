type SeatData = { transportType?: string; totalSeats?: number };

// Сколько пассажиров помещается в машину. «Всего мест» считается вместе с водителем.
export function passengerSeats(data: SeatData): number {
  return (data.totalSeats || 4) - 1;
}

export function tentSpots(data: SeatData): number {
  return data.totalSeats || 2;
}

// Предел заявок такого типа на позицию; null — без ограничения.
export function claimLimit(
  blockType: string,
  claimType: string,
  data: SeatData
): number | null {
  if (blockType === "transport" && claimType === "book_seat" && data.transportType === "car") {
    return passengerSeats(data);
  }
  if (blockType === "tent" && claimType === "book_spot") return tentSpots(data);
  return null;
}
