import { Prisma } from '@prisma/client';
import { BALANCE_METHOD_ID } from '../balance/method';
import { prisma } from '../db';

/** Centavos que llegaron por el pago `p` */
export const RECEIVED_CENTS = Prisma.sql`COALESCE(p.received_cents, ROUND(p.amount::numeric * 100)::int)`;
/** Pagos `p` cuyo dinero sí llegó, aunque después se devuelva */
export const MONEY_ARRIVED = Prisma.sql`(p.status IN ('approved', 'completed') OR p.money_received)`;
/** Centavos de la devolución `r` */
export const REFUND_CENTS = Prisma.sql`ROUND(r.amount::numeric * 100)::int`;

/** El pago `p` entró por el banco: el que se hizo con saldo ya había entrado al recargar */
export const FROM_BANK = Prisma.sql`p.payment_method_id <> ${BALANCE_METHOD_ID}::uuid`;

/** Dinero recibido, en dólares: el de un sorteo (también con saldo) o todo lo que entró al banco. Suma centavos: con dólares, los decimales se desvían. */
export async function sumReceived({ raffleId, since }: { raffleId?: string; since?: Date }): Promise<number> {
  const [{ cents }] = await prisma.$queryRaw<Array<{ cents: bigint | null }>>`
    SELECT SUM(${RECEIVED_CENTS}) AS cents FROM payment_transactions p
    WHERE ${MONEY_ARRIVED}
      ${raffleId ? Prisma.sql`AND p.raffle_id = ${raffleId}::uuid` : Prisma.sql`AND ${FROM_BANK}`}
      ${since ? Prisma.sql`AND p.reviewed_at >= ${since}` : Prisma.empty}`;
  return Number(cents ?? 0) / 100;
}
