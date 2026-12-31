import { describe, expect, it } from 'vitest';
import { parseCents } from '../../src/lib/payments/money';
import { settle } from '../../src/lib/payments/received';

describe('settle: qué cubre lo recibido', () => {
  it.each([
    // recibido, total, boletos → completo, boletos cubiertos, sobra
    [1000, 1000, 5, true, 5, 0],
    [1250, 1000, 5, true, 5, 250],
    [600, 1000, 5, false, 3, 0],
    [650, 1000, 5, false, 3, 50],
    [199, 1000, 5, false, 0, 199],
    [900, 900, 10, true, 10, 0],
    // Con descuento: 10 boletos por $9,00
    [500, 900, 10, false, 5, 50],
    // El precio por boleto no es exacto: 3 por $10,00
    [667, 1000, 3, false, 2, 0],
    [666, 1000, 3, false, 1, 333],
  ])('%i de %i por %i boletos', (received, due, tickets, full, covered, excess) => {
    expect(settle(received, due, tickets)).toEqual({ full, tickets: covered, excess });
  });

  it('un plan no se da en partes', () => {
    expect(settle(500, 999, null)).toEqual({ full: false, tickets: null, excess: 500 });
    expect(settle(1099, 999, null)).toEqual({ full: true, tickets: null, excess: 100 });
  });

  it('nunca reparte más de lo que llegó', () => {
    for (let tickets = 1; tickets <= 12; tickets += 1) for (let due = tickets; due < 400; due += 7) for (let received = 1; received < due; received += 3) {
      const { tickets: covered, excess } = settle(received, due, tickets);
      expect(covered! < tickets).toBe(true);
      expect(excess).toBeGreaterThanOrEqual(0);
      expect(excess).toBeLessThanOrEqual(received);
    }
  });
});

it('parseCents acepta coma o punto y hasta dos decimales', () => {
  expect(['12', '12,5', ' 12.50 ', '0,07'].map(parseCents)).toEqual([1200, 1250, 1250, 7]);
  expect(['', '-1', '1,234', '1.000,50', 'doce', '1e3'].map(parseCents)).toEqual([null, null, null, null, null, null]);
});
