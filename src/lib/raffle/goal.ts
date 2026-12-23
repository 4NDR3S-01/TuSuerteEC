const toCents = (value: number) => Math.round(value * 100);

/** Boletos que hay que vender para cubrir los costos (0 si falta algún dato) */
export function suggestedMinTickets(costs: number, ticketPrice: number): number {
  if (!(costs > 0) || !(ticketPrice > 0)) return 0;
  return Math.ceil(toCents(costs) / toCents(ticketPrice));
}

/** Lo que queda después de cubrir los costos */
export function projectedProfit({ tickets, ticketPrice, costs }: { tickets: number; ticketPrice: number; costs: number }): number {
  return (tickets * toCents(ticketPrice) - toCents(costs)) / 100;
}

/** Avance de la meta que ve el público: entero de 0 a 100, hacia abajo para no anunciarla antes de tiempo */
export function goalPercent(sold: number, min: number | null | undefined): number | null {
  if (!min || min <= 0) return null;
  return Math.min(100, Math.floor((sold * 100) / min));
}
