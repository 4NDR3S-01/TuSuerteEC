import type { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { formatPrice } from '../format';

type Tx = Prisma.TransactionClient;

/** Error con mensaje apto para mostrar */
export class BalanceError extends Error {}

export type MovementKind = 'topup' | 'purchase' | 'refund' | 'correction' | 'adjustment' | 'withdrawal' | 'withdrawal_return';
type Movement = {
  userId: string;
  /** Con signo: positivo entra, negativo sale */
  cents: number;
  kind: MovementKind;
  /** Identifica la operación: repetirla falla en lugar de mover el dinero dos veces */
  key: string;
  transactionId?: string;
  refundId?: string;
  adjustmentId?: string;
  actorId?: string | null;
};

export const balanceOf = async (db: Tx | typeof prisma, userId: string): Promise<number> =>
  (await db.balance_accounts.findUnique({ where: { user_id: userId }, select: { cents: true } }))?.cents ?? 0;

/** Bloquea el saldo de la persona hasta el final de la transacción. Va después de los bloqueos del sorteo y del pago. */
export async function lockBalance(tx: Tx, userId: string): Promise<number> {
  await tx.$executeRaw`INSERT INTO balance_accounts (user_id) VALUES (${userId}::uuid) ON CONFLICT DO NOTHING`;
  const [{ cents }] = await tx.$queryRaw<Array<{ cents: number }>>`SELECT cents FROM balance_accounts WHERE user_id = ${userId}::uuid FOR UPDATE`;
  return cents;
}

/** Única forma de mover saldo: cambia el total y anota el movimiento juntos. Nunca lo deja negativo. */
export async function moveBalance(tx: Tx, { userId, cents, kind, key, transactionId, refundId, adjustmentId, actorId }: Movement): Promise<number> {
  if (!Number.isInteger(cents) || cents === 0) throw new Error(`Movimiento de saldo no válido: ${cents}`);
  const before = await lockBalance(tx, userId);
  const after = before + cents;
  if (after < 0) throw new BalanceError(`El saldo no alcanza: hay ${formatPrice(before / 100)}.`);
  await tx.balance_accounts.update({ where: { user_id: userId }, data: { cents: after } });
  await tx.balance_movements.create({
    data: { user_id: userId, cents, balance_after: after, kind, key, transaction_id: transactionId, refund_id: refundId, adjustment_id: adjustmentId, actor_id: actorId },
  });
  return after;
}

/** Lo que acreditó un pago, ya con sus correcciones */
export async function creditedBy(tx: Tx, transactionId: string): Promise<number> {
  return (await tx.balance_movements.aggregate({ where: { transaction_id: transactionId, refund_id: null }, _sum: { cents: true } }))._sum.cents ?? 0;
}
