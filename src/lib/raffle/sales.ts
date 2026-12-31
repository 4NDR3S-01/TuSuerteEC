import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { RECEIVED_CENTS, REFUND_CENTS } from '../payments/totals';
import type { RaffleSales } from './goal';

type Tx = Prisma.TransactionClient;

/**
 * Lo que cuenta para la meta de cada sorteo: boletos comprados y dinero aprobado, menos devoluciones.
 * Los boletos de planes y los excluidos no suman, ni el dinero de quien fue excluido.
 */
export async function raffleSales(db: Tx | typeof prisma, raffleIds: string[]): Promise<Map<string, RaffleSales>> {
  const found = new Map<string, RaffleSales>(raffleIds.map((id) => [id, { tickets: 0, cents: 0 }]));
  if (raffleIds.length === 0) return found;
  const ids = Prisma.join(raffleIds.map((id) => Prisma.sql`${id}::uuid`));
  const [tickets, money] = await Promise.all([
    db.raffle_entries.groupBy({ by: ['raffle_id'], where: { raffle_id: { in: raffleIds }, entry_source: 'manual_purchase', excluded_at: null }, _count: true }),
    db.$queryRaw<Array<{ raffle_id: string; cents: number }>>`
      SELECT p.raffle_id, SUM(${RECEIVED_CENTS} - COALESCE((SELECT SUM(${REFUND_CENTS}) FROM refunds r WHERE r.transaction_id = p.id AND r.status <> 'dismissed'), 0))::int AS cents
      FROM payment_transactions p
      WHERE p.raffle_id IN (${ids}) AND p.status IN ('approved', 'completed')
        AND NOT EXISTS (SELECT 1 FROM raffle_entries e WHERE e.payment_transaction_id = p.id AND e.excluded_at IS NOT NULL AND NOT e.voided)
      GROUP BY p.raffle_id`,
  ]);
  for (const row of tickets) found.get(row.raffle_id)!.tickets = row._count;
  for (const row of money) found.get(row.raffle_id)!.cents = row.cents;
  return found;
}
