import { describe, expect, it } from 'vitest';
import { bestDiscount, capFor, chooseRewards, totalOf, type Reward } from '../../src/lib/marketing/rewards';

const CAP = { capPercent: 30, capCents: 1000 };
const reward = (id: string, percent = 10, validUntil: string | null = `2027-01-${id}`): Reward => ({ id, percent, validUntil, source: 'referral' });

describe('descuentos que se suman', () => {
  it('suma hasta 30 % y nunca más de $10', () => {
    const five = ['01', '02', '03', '04', '05'].map((id) => reward(id));
    expect(chooseRewards(five, 2000, CAP)).toEqual([{ codeId: '01', cents: 200 }, { codeId: '02', cents: 200 }, { codeId: '03', cents: 200 }]);
    // $50: el segundo llega a $10 y el tercero se guarda
    expect(chooseRewards(five, 5000, CAP)).toEqual([{ codeId: '01', cents: 500 }, { codeId: '02', cents: 500 }]);
    // $200: uno solo ya pasa del tope; se usa en parte y se consume entero
    expect(chooseRewards(five, 20_000, CAP)).toEqual([{ codeId: '01', cents: 1000 }]);
    // $40: el tercero solo aporta lo que falta
    expect(chooseRewards(five, 4000, CAP).map((line) => line.cents)).toEqual([400, 400, 200]);
  });

  it('usa primero los que vencen antes, sin importar el orden en que llegan', () => {
    expect(chooseRewards([reward('09'), reward('30', 10, null), reward('02')], 1000, { capPercent: 20, capCents: 1000 }).map((line) => line.codeId)).toEqual(['02', '09']);
  });

  it('no gasta uno que sobra', () => {
    // 5 % vence antes, pero el de 30 % alcanza el tope solo
    expect(chooseRewards([reward('01', 5), reward('02', 30)], 1000, CAP)).toEqual([{ codeId: '02', cents: 300 }]);
  });

  it('nunca pasa el tope ni deja el total en cero, con cualquier combinación', () => {
    for (let i = 0; i < 3000; i += 1) {
      const subtotal = 1 + Math.floor(Math.random() * 30_000);
      const cap = { capPercent: 1 + Math.floor(Math.random() * 90), capCents: 1 + Math.floor(Math.random() * 3000) };
      const rewards = Array.from({ length: Math.floor(Math.random() * 8) }, (_, index) => reward(String(index + 10), 1 + Math.floor(Math.random() * 50)));
      const lines = chooseRewards(rewards, subtotal, cap);
      const limit = capFor(cap, subtotal);
      expect(totalOf(lines)).toBeLessThanOrEqual(limit);
      expect(lines.every((line) => Number.isInteger(line.cents) && line.cents > 0)).toBe(true);
      expect(subtotal - totalOf(lines)).toBeGreaterThan(0);
      // Ninguno está de más: sin cualquiera de ellos se descontaría menos
      for (const line of lines) expect(totalOf(chooseRewards(rewards.filter((item) => lines.some((other) => other.codeId === item.id && other !== line)), subtotal, cap))).toBeLessThan(totalOf(lines));
    }
  });

  it('un código promocional no se suma: gana el que más descuenta', () => {
    const earned = [{ codeId: 'a', cents: 200 }, { codeId: 'b', cents: 200 }];
    expect(bestDiscount({ codeId: 'promo', cents: 300 }, earned)).toEqual(earned);
    // Si empatan, se guardan los ganados
    expect(bestDiscount({ codeId: 'promo', cents: 400 }, earned)).toEqual([{ codeId: 'promo', cents: 400 }]);
    expect(bestDiscount(null, earned)).toEqual(earned);
  });
});
