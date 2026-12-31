import { toCents } from '../payments/money';

/** Cálculo de los descuentos. Lo usan igual la pantalla, el simulador y el servidor, que decide. */

/** Descuento ganado: «Invita y gana» o primera compra */
export type Reward = { id: string; percent: number; validUntil: string | null; source: string };
export type DiscountCap = { capPercent: number; capCents: number };
export type DiscountLine = { codeId: string; cents: number };

/** Orígenes que se aplican solos y se suman entre sí */
export const REWARD_SOURCES = ['referral', 'welcome'];

export function discountName({ source, code }: { source: string; code: string }): string {
  return source === 'welcome' ? 'Primera compra' : source === 'referral' ? 'Por invitar a un amigo' : `Código ${code}`;
}

/** Descuento en centavos de un código; nunca deja el total en cero */
export function computeDiscountCents(code: { discount_type: string; value: number }, subtotalCents: number): number {
  const raw = code.discount_type === 'percent' ? Math.round((subtotalCents * code.value) / 100) : toCents(code.value);
  return Math.max(0, Math.min(raw, subtotalCents - 1));
}

/** Lo máximo que pueden descontar juntos en esta compra */
export function capFor({ capPercent, capCents }: DiscountCap, subtotalCents: number): number {
  return Math.max(0, Math.min(Math.floor((subtotalCents * capPercent) / 100), capCents, subtotalCents - 1));
}

/**
 * Descuentos que se gastan en esta compra: primero los que vencen antes y solo los necesarios para llegar al
 * tope. El último puede aprovecharse en parte; se consume entero.
 */
export function chooseRewards(rewards: readonly Reward[], subtotalCents: number, cap: DiscountCap): DiscountLine[] {
  const limit = capFor(cap, subtotalCents);
  const expiry = (reward: Reward) => (reward.validUntil ? new Date(reward.validUntil).getTime() : Infinity);
  let chosen: DiscountLine[] = [];
  let sum = 0;
  for (const reward of [...rewards].sort((a, b) => expiry(a) - expiry(b) || (a.id < b.id ? -1 : 1))) {
    if (sum >= limit) break;
    const cents = computeDiscountCents({ discount_type: 'percent', value: reward.percent }, subtotalCents);
    if (cents === 0) continue;
    chosen.push({ codeId: reward.id, cents });
    sum += cents;
  }
  // Uno pequeño puede sobrar cuando otro mayor alcanza solo: se guarda para otra compra
  for (const line of [...chosen].reverse()) {
    if (sum - line.cents < limit) continue;
    chosen = chosen.filter((other) => other !== line);
    sum -= line.cents;
  }
  let left = limit;
  return chosen.map((line) => {
    const cents = Math.min(line.cents, left);
    left -= cents;
    return { ...line, cents };
  });
}

export const totalOf = (lines: readonly DiscountLine[]): number => lines.reduce((sum, line) => sum + line.cents, 0);

/** Un código promocional no se suma a los descuentos ganados: se usa lo que más descuente */
export function bestDiscount(promo: DiscountLine | null, rewards: readonly DiscountLine[]): DiscountLine[] {
  return promo && promo.cents >= totalOf(rewards) ? [promo] : [...rewards];
}
