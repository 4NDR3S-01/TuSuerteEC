import { Prisma } from '@prisma/client';
import { prisma } from '../db';

/** Centavos que llegaron por el pago `p` */
export const RECEIVED_CENTS = Prisma.sql`COALESCE(p.received_cents, ROUND(p.amount::numeric * 100)::int)`;
/** Pagos `p` cuyo dinero sí llegó, aunque después se devuelva */
export const MONEY_ARRIVED = Prisma.sql`(p.status IN ('approved', 'completed') OR p.money_received)`;
/** Centavos de la devolución `r` */
export const REFUND_CENTS = Prisma.sql`ROUND(r.amount::numeric * 100)::int`;

/** Dinero recibido, en dólares. Suma centavos: con dólares, los decimales se desvían. */
export async function sumReceived({ raffleId, since }: { raffleId?: string; since?: Date }): Promise<number> {
  const [{ cents }] = await prisma.$queryRaw<Array<{ cents: bigint | null }>>`
    SELECT SUM(${RECEIVED_CENTS}) AS cents FROM payment_transactions p
    WHERE ${MONEY_ARRIVED}
      ${raffleId ? Prisma.sql`AND p.raffle_id = ${raffleId}::uuid` : Prisma.empty}
      ${since ? Prisma.sql`AND p.reviewed_at >= ${since}` : Prisma.empty}`;
  return Number(cents ?? 0) / 100;
}
