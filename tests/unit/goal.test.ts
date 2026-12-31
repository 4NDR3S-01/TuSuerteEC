import { describe, expect, it } from 'vitest';
import { goalPercent, goalReached, projectedProfit, suggestedMinTickets } from '../../src/lib/raffle/goal';

describe('meta mínima', () => {
  it('sugiere los boletos que cubren los costos', () => {
    expect(suggestedMinTickets(1000, 3)).toBe(334);
    expect(suggestedMinTickets(10, 0.1)).toBe(100);
    expect(suggestedMinTickets(0.3, 0.1)).toBe(3);
    for (const [costs, price] of [[0, 3], [-5, 3], [100, 0], [100, -1], [Number.NaN, 1]]) expect(suggestedMinTickets(costs, price)).toBe(0);
  });

  it('calcula la ganancia después de los costos', () => {
    expect(projectedProfit({ tickets: 800, ticketPrice: 2, costs: 850 })).toBe(750);
    expect(projectedProfit({ tickets: 3, ticketPrice: 0.1, costs: 0.3 })).toBe(0);
    expect(projectedProfit({ tickets: 1, ticketPrice: 2, costs: 10 })).toBe(-8);
  });

  it('el porcentaje es entero, no pasa de 100 y nunca anuncia la meta antes de tiempo', () => {
    const tickets = (sold: number, min: number | null) => goalPercent({ tickets: sold, cents: 0 }, { min_tickets: min, min_amount_cents: null });
    expect(tickets(292, 400)).toBe(73);
    expect(tickets(399, 400)).toBe(99);
    expect(tickets(400, 400)).toBe(100);
    expect(tickets(900, 400)).toBe(100);
    expect(tickets(0, 400)).toBe(0);
    expect(tickets(29, 100)).toBe(29);
    expect(tickets(10, null)).toBeNull();
  });

  it('con dos metas muestra la que va más atrasada y exige ambas', () => {
    const goal = { min_tickets: 100, min_amount_cents: 50_000 };
    expect(goalPercent({ tickets: 100, cents: 30_000 }, goal)).toBe(60);
    expect(goalPercent({ tickets: 20, cents: 90_000 }, goal)).toBe(20);
    expect(goalPercent({ tickets: 100, cents: 49_999 }, goal)).toBe(99);
    expect(goalPercent({ tickets: 0, cents: -500 }, goal)).toBe(0);
    expect(goalReached({ tickets: 100, cents: 49_999 }, goal)).toBe(false);
    expect(goalReached({ tickets: 99, cents: 50_000 }, goal)).toBe(false);
    expect(goalReached({ tickets: 100, cents: 50_000 }, goal)).toBe(true);
    expect(goalReached({ tickets: 100, cents: 0 }, { min_tickets: 100, min_amount_cents: null })).toBe(true);
  });
});
