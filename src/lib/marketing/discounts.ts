import 'server-only';

import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { fromCents, toCents } from '../payments/money';
import { getReferralSettings } from '../settings';
import { REWARD_SOURCES, bestDiscount, chooseRewards, computeDiscountCents, discountName, totalOf, type DiscountLine, type Reward } from './rewards';
import { hasKeptPayment } from './first-purchase';

type Tx = Prisma.TransactionClient;

export type DiscountScope = 'raffles' | 'plans';

export class DiscountError extends Error {}

export function normalizeDiscountCode(code: string | null | undefined) {
  return String(code ?? '').trim().toUpperCase().replace(/\s+/g, '');
}

type DiscountCodeRow = {
  id: string;
  code: string;
  discount_type: string;
  value: number;
  applies_to: string;
  raffle_id: string | null;
  max_uses: number | null;
  max_uses_per_user: number;
  valid_from: Date | null;
  valid_until: Date | null;
  is_active: boolean;
  owner_user_id: string | null;
};

/** ¿Queda un uso de este código para esta persona? Lo bloquea para que dos compras no tomen el mismo. */
export async function discountStillFree(tx: Tx, codeId: string, userId: string): Promise<boolean> {
  await tx.$queryRaw`SELECT id FROM discount_codes WHERE id = ${codeId}::uuid FOR UPDATE`;
  const code = await tx.discount_codes.findUniqueOrThrow({ where: { id: codeId }, select: { max_uses: true, max_uses_per_user: true } });
  const activeUse = { code_id: codeId, status: { in: ['pending', 'confirmed'] } };
  const [total, own] = [await tx.discount_redemptions.count({ where: activeUse }), await tx.discount_redemptions.count({ where: { ...activeUse, user_id: userId } })];
  return (code.max_uses === null || total < code.max_uses) && own < code.max_uses_per_user;
}

/**
 * Valida un código para un usuario y una compra. Con `lock: true` bloquea la fila del código
 * para que dos pagos simultáneos no superen su límite de usos.
 */
export async function resolveDiscount(
  tx: Tx,
  params: { code: string; userId: string; scope: DiscountScope; raffleId?: string | null; subtotal: number; lock?: boolean },
) {
  const normalized = normalizeDiscountCode(params.code);
  if (!normalized) throw new DiscountError('Ingresa un código de descuento.');
  if (normalized.length > 40) throw new DiscountError('El código de descuento no es válido.');

  const rows = params.lock
    ? await tx.$queryRaw<DiscountCodeRow[]>`
        SELECT id, code, discount_type, value, applies_to, raffle_id, max_uses, max_uses_per_user,
               valid_from, valid_until, is_active, owner_user_id
        FROM discount_codes WHERE code = ${normalized} FOR UPDATE`
    : await tx.discount_codes.findMany({ where: { code: normalized } });
  const code = rows[0] as DiscountCodeRow | undefined;

  const now = new Date();
  if (!code || !code.is_active) throw new DiscountError('El código de descuento no existe o no está activo.');
  if (code.owner_user_id && code.owner_user_id !== params.userId) throw new DiscountError('Este código es personal y no está a tu nombre.');
  if (code.owner_user_id) throw new DiscountError('Los descuentos que ganaste se aplican solos: no hace falta escribirlos.');
  if (code.valid_from && code.valid_from > now) throw new DiscountError('Este código todavía no está vigente.');
  if (code.valid_until && code.valid_until < now) throw new DiscountError('Este código ya expiró.');
  if (code.applies_to !== 'all' && code.applies_to !== params.scope) {
    throw new DiscountError(code.applies_to === 'plans' ? 'Este código solo aplica a planes.' : 'Este código solo aplica a boletos de sorteos.');
  }
  if (code.raffle_id && code.raffle_id !== params.raffleId) throw new DiscountError('Este código no aplica a este sorteo.');

  const activeUse = { code_id: code.id, status: { in: ['pending', 'confirmed'] } };
  const [totalUses, userUses] = await Promise.all([
    tx.discount_redemptions.count({ where: activeUse }),
    tx.discount_redemptions.count({ where: { ...activeUse, user_id: params.userId } }),
  ]);
  if (code.max_uses !== null && totalUses >= code.max_uses) throw new DiscountError('Este código ya alcanzó su límite de usos.');
  if (userUses >= code.max_uses_per_user) throw new DiscountError('Ya usaste este código el máximo de veces permitido.');

  return {
    codeId: code.id,
    code: code.code,
    discount_type: code.discount_type,
    value: code.value,
    cents: computeDiscountCents(code, toCents(params.subtotal)),
    label: code.discount_type === 'percent' ? `${code.value}% de descuento` : `${fromCents(toCents(code.value)).toFixed(2)} USD de descuento`,
  };
}

/** Descuentos ganados que esta persona puede usar hoy. Con `lock`, ninguna otra compra los toma a la vez. */
export async function availableRewards(db: Tx | typeof prisma, userId: string, { lock = false } = {}): Promise<Reward[]> {
  if (lock) await db.$queryRaw`SELECT id FROM discount_codes WHERE owner_user_id = ${userId}::uuid ORDER BY id FOR UPDATE`;
  const codes = await db.discount_codes.findMany({
    where: {
      owner_user_id: userId, source: { in: REWARD_SOURCES }, is_active: true, valid_until: { gt: new Date() },
      redemptions: { none: { status: { in: ['pending', 'confirmed'] } } },
    },
    select: { id: true, value: true, valid_until: true, source: true },
  });
  // El de bienvenida es solo para la primera compra
  const first = codes.some((code) => code.source === 'welcome') && !(await hasKeptPayment(db, userId));
  return codes
    .filter((code) => code.source !== 'welcome' || first)
    .map((code) => ({ id: code.id, percent: code.value, validUntil: code.valid_until?.toISOString() ?? null, source: code.source }));
}

/** Lo que la pantalla de compra necesita para mostrar el total */
export async function loadMyDiscounts(userId: string) {
  const [rewards, { capPercent, capCents }] = await Promise.all([availableRewards(prisma, userId), getReferralSettings()]);
  return { rewards, cap: { capPercent, capCents } };
}

export type DiscountQuote = { discount: number; total: number; lines: DiscountLine[]; /** Para el resumen del pago */ names: string };

/** Decide y reserva los descuentos de una compra, dentro de su transacción */
export async function quoteDiscounts(
  tx: Tx,
  params: { code?: string | null; useRewards?: boolean; userId: string; scope: DiscountScope; raffleId?: string | null; subtotal: number },
): Promise<DiscountQuote | null> {
  const promo = params.code ? await resolveDiscount(tx, { ...params, code: params.code, lock: true }) : null;
  const rewards = params.useRewards === false ? [] : await availableRewards(tx, params.userId, { lock: true });
  const subtotalCents = toCents(params.subtotal);
  const earned = rewards.length > 0 ? chooseRewards(rewards, subtotalCents, await getReferralSettings(tx)) : [];
  const lines = bestDiscount(promo && { codeId: promo.codeId, cents: promo.cents }, earned).filter((line) => line.cents > 0);
  if (lines.length === 0) return null;

  const sourceOf = (id: string) => rewards.find((reward) => reward.id === id)?.source ?? 'admin';
  const names = Array.from(new Set(lines.map((line) => discountName({ source: sourceOf(line.codeId), code: promo?.code ?? '' }))));
  const cents = totalOf(lines);
  return { discount: fromCents(cents), total: fromCents(subtotalCents - cents), lines, names: names.join(', ') };
}

/**
 * Los descuentos de estos pagos vuelven a estar disponibles. Con `renew` (nosotros cancelamos el sorteo) los
 * ganados reciben un plazo nuevo: la persona no perdió su descuento por nada que haya hecho.
 */
export async function releaseDiscounts(tx: Tx, transactionIds: string[], { renew = false } = {}): Promise<void> {
  if (transactionIds.length === 0) return;
  const where = { transaction_id: { in: transactionIds }, status: { not: 'released' } };
  const used = renew ? await tx.discount_redemptions.findMany({ where: { ...where, discount_codes: { source: { in: REWARD_SOURCES } } }, select: { code_id: true } }) : [];
  await tx.discount_redemptions.updateMany({ where, data: { status: 'released' } });
  if (used.length === 0) return;
  const { validityDays } = await getReferralSettings(tx);
  const validUntil = new Date(Date.now() + validityDays * 86_400_000);
  await tx.discount_codes.updateMany({ where: { id: { in: used.map((row) => row.code_id) }, valid_until: { lt: validUntil } }, data: { valid_until: validUntil } });
}
