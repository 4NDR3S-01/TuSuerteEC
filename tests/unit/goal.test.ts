import { describe, expect, it } from 'vitest';
import { goalPercent, projectedProfit, suggestedMinTickets } from '../../src/lib/raffle/goal';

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
    expect(goalPercent(292, 400)).toBe(73);
    expect(goalPercent(399, 400)).toBe(99);
    expect(goalPercent(400, 400)).toBe(100);
    expect(goalPercent(900, 400)).toBe(100);
    expect(goalPercent(0, 400)).toBe(0);
    expect(goalPercent(29, 100)).toBe(29);
    expect(goalPercent(10, null)).toBeNull();
  });
});
