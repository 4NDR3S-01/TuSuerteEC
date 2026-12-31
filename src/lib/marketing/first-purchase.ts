import { Prisma } from '@prisma/client';
import { RECEIVED_CENTS, REFUND_CENTS } from '../payments/totals';

/** ¿Tiene algún pago aprobado, aparte de `except`? Una recarga de saldo o uno devuelto por completo no cuentan como compra. */
export async function hasKeptPayment(db: Pick<Prisma.TransactionClient, '$queryRaw'>, userId: string, except?: string): Promise<boolean> {
  const [{ kept }] = await db.$queryRaw<Array<{ kept: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM payment_transactions p
      WHERE p.user_id = ${userId}::uuid ${except ? Prisma.sql`AND p.id <> ${except}::uuid` : Prisma.empty} AND p.status IN ('approved', 'completed') AND p.transaction_type <> 'balance_topup'
        AND ${RECEIVED_CENTS} > COALESCE((SELECT SUM(${REFUND_CENTS}) FROM refunds r WHERE r.transaction_id = p.id), 0)
    ) AS kept`;
  return kept;
}
