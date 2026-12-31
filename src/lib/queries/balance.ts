import 'server-only';

import type { Prisma } from '@prisma/client';
import { balanceOf } from '../balance/ledger';
import { TOPUP } from '../balance/method';
import { prisma } from '../db';
import { PURCHASE_SELECT, awaitingProof, toPurchase } from '../payments/purchase';
import { getBalanceSettings } from '../settings';
import { pageRange, type Page } from './page';

const MOVEMENT_SELECT = {
  id: true, cents: true, balance_after: true, kind: true, transaction_id: true, created_at: true,
  payment_transactions: { select: { transaction_type: true, metadata: true, raffles: { select: { title: true } } } },
  balance_adjustments: { select: { reason: true } },
} satisfies Prisma.balance_movementsSelect;

export type BalanceMovement = { id: string; cents: number; after: number; text: string; paymentId: string | null; at: string };

function toMovement(row: Prisma.balance_movementsGetPayload<{ select: typeof MOVEMENT_SELECT }>): BalanceMovement {
  const plan = (row.payment_transactions?.metadata as { plan_name?: string } | null)?.plan_name;
  const what = row.payment_transactions?.transaction_type === TOPUP ? 'una recarga' : row.payment_transactions?.raffles ? `"${row.payment_transactions.raffles.title}"` : plan ? `el plan ${plan}` : 'un pago';
  const TEXT: Record<string, string> = {
    topup: 'Recarga', purchase: `Compra de ${what}`.replace('de el', 'del'), refund: `Devolución de ${what}`.replace('de el', 'del'), correction: `Corrección de ${what}`.replace('de el', 'del'),
    adjustment: `Ajuste: ${row.balance_adjustments?.reason ?? ''}`, withdrawal: 'Retiro a tu banco', withdrawal_return: 'Retiro que no se transfirió',
  };
  return { id: row.id, cents: row.cents, after: row.balance_after, text: TEXT[row.kind] ?? row.kind, paymentId: row.transaction_id, at: row.created_at.toISOString() };
}

export async function loadMovements(userId: string, requested: number): Promise<Page<BalanceMovement>> {
  const where = { user_id: userId };
  const total = await prisma.balance_movements.count({ where });
  const { page, pages, skip, take } = pageRange(total, requested);
  const rows = await prisma.balance_movements.findMany({ where, orderBy: { seq: 'desc' }, skip, take, select: MOVEMENT_SELECT });
  return { rows: rows.map(toMovement), total, page, pages };
}

/** Lo que necesita una compra: `null` si no se puede pagar con saldo */
export async function balanceForPurchase(userId: string): Promise<number | null> {
  return (await getBalanceSettings()).enabled ? balanceOf(prisma, userId) : null;
}

/** El menú muestra «Saldo» si está encendido o si la persona todavía tiene algo ahí */
export async function showsBalance(userId: string): Promise<boolean> {
  return (await getBalanceSettings()).enabled || (await prisma.balance_movements.count({ where: { user_id: userId } })) > 0;
}

export async function loadMyBalance(userId: string, requested: number) {
  const mine = { user_id: userId, transaction_type: TOPUP };
  const [settings, cents, movements, unfinished, reviewing, withdrawals] = await Promise.all([
    getBalanceSettings(), balanceOf(prisma, userId), loadMovements(userId, requested),
    prisma.payment_transactions.findFirst({ where: { ...mine, ...awaitingProof(new Date()) }, select: PURCHASE_SELECT }),
    prisma.payment_transactions.findFirst({ where: { ...mine, status: 'pending' }, select: { id: true, amount: true } }),
    prisma.refunds.findMany({ where: { user_id: userId, transaction_id: null }, orderBy: { created_at: 'desc' }, take: 5 }),
  ]);
  return { settings, cents, movements, unfinished: unfinished && toPurchase(unfinished), reviewing, withdrawals };
}

/** Dinero ajeno que guarda el negocio, y quién lo tiene */
export async function loadBalances(requested: number) {
  const where = { cents: { gt: 0 } };
  const [settings, sum, topups, withdrawing, adjustments] = await Promise.all([
    getBalanceSettings(),
    prisma.balance_accounts.aggregate({ where, _sum: { cents: true }, _count: true }),
    prisma.payment_transactions.count({ where: { transaction_type: TOPUP, status: 'pending' } }),
    prisma.refunds.aggregate({ where: { transaction_id: null, status: 'ready' }, _count: true, _sum: { amount: true } }),
    prisma.balance_adjustments.findMany({
      where: { status: 'pending' }, orderBy: { created_at: 'asc' },
      select: { id: true, cents: true, reason: true, created_at: true, user_id: true, requested_by: true, profiles: { select: { full_name: true, balance_account: { select: { cents: true } } } }, requester: { select: { full_name: true } } },
    }),
  ]);
  const { page, pages, skip, take } = pageRange(sum._count, requested);
  const people = await prisma.balance_accounts.findMany({ where, orderBy: [{ cents: 'desc' }, { user_id: 'asc' }], skip, take, select: { user_id: true, cents: true, profiles: { select: { full_name: true, id_number: true } } } });
  return {
    settings, owed: sum._sum.cents ?? 0, topups, withdrawing: { count: withdrawing._count, amount: withdrawing._sum.amount ?? 0 },
    adjustments: adjustments.map((row) => ({ id: row.id, cents: row.cents, reason: row.reason, at: row.created_at.toISOString(), userId: row.user_id, person: row.profiles.full_name, before: row.profiles.balance_account?.cents ?? 0, requestedBy: row.requested_by, requester: row.requester.full_name })),
    people: { rows: people.map((row) => ({ id: row.user_id, name: row.profiles.full_name, idNumber: row.profiles.id_number, cents: row.cents })), total: sum._count, page, pages },
  };
}
export type AdjustmentRow = Awaited<ReturnType<typeof loadBalances>>['adjustments'][number];
