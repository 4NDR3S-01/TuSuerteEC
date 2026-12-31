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

export type RaffleSales = { tickets: number; cents: number };
export type RaffleGoal = { min_tickets: number | null; min_amount_cents: number | null };

export function goalReached(sales: RaffleSales, goal: RaffleGoal): boolean {
  return sales.tickets >= (goal.min_tickets ?? 0) && sales.cents >= (goal.min_amount_cents ?? 0);
}

/** Avance que ve el público: el menor entre boletos y dinero, hacia abajo para no anunciar la meta antes de tiempo */
export function goalPercent(sales: RaffleSales, { min_tickets, min_amount_cents }: RaffleGoal): number | null {
  const advances = ([[sales.tickets, min_tickets], [sales.cents, min_amount_cents]] as const)
    .filter(([, min]) => min && min > 0)
    .map(([current, min]) => Math.max(0, Math.min(100, Math.floor((current * 100) / min!))));
  return advances.length > 0 ? Math.min(...advances) : null;
}
