import 'server-only';

import { toCsv } from '../csv';
import { prisma } from '../db';

export type MonthReport = { month: Date; received: number; refunded: number; net: number; approved: number; tickets: number; signups: number };

/**
 * Últimos seis meses. "Recibido" incluye los pagos rechazados cuyo dinero sí llegó:
 * así, al devolverlos, el neto queda en cero.
 */
export async function loadMonthlyReport(): Promise<MonthReport[]> {
  const rows = await prisma.$queryRaw<Array<{ month: Date } & Record<'received' | 'refunded' | 'approved' | 'tickets' | 'signups', number | bigint | null>>>`
    WITH months AS (
      SELECT generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') AS month
    )
    SELECT m.month,
      (SELECT SUM(amount) FROM payment_transactions p WHERE (p.status IN ('approved','completed') OR p.money_received) AND date_trunc('month', p.reviewed_at) = m.month) AS received,
      (SELECT SUM(amount) FROM refunds r WHERE r.status = 'paid' AND date_trunc('month', r.paid_at) = m.month) AS refunded,
      (SELECT COUNT(*) FROM payment_transactions p WHERE p.status IN ('approved','completed') AND date_trunc('month', p.reviewed_at) = m.month) AS approved,
      (SELECT COUNT(*) FROM raffle_entries e WHERE date_trunc('month', e.created_at) = m.month) AS tickets,
      (SELECT COUNT(*) FROM profiles pr WHERE pr.role = 'participant' AND date_trunc('month', pr.created_at) = m.month) AS signups
    FROM months m ORDER BY m.month`;
  return rows.map((row) => {
    const received = Number(row.received ?? 0);
    const refunded = Number(row.refunded ?? 0);
    return { month: row.month, received, refunded, net: received - refunded, approved: Number(row.approved), tickets: Number(row.tickets), signups: Number(row.signups) };
  });
}

export function monthlyCsv(rows: MonthReport[]): string {
  return toCsv(
    ['Mes', 'Recibido', 'Devuelto', 'Neto', 'Pagos aprobados', 'Boletos emitidos', 'Registros'],
    rows.map((row) => [row.month.toISOString().slice(0, 7), row.received.toFixed(2), row.refunded.toFixed(2), row.net.toFixed(2), row.approved, row.tickets, row.signups]),
  );
}

/** Dinero recibido menos devoluciones pagadas, desde una fecha o en todo el historial */
export async function loadNetIncome(since?: Date): Promise<number> {
  const [received, refunded] = await Promise.all([
    prisma.payment_transactions.aggregate({
      where: { OR: [{ status: { in: ['approved', 'completed'] } }, { money_received: true }], ...(since ? { reviewed_at: { gte: since } } : {}) },
      _sum: { amount: true },
    }),
    prisma.refunds.aggregate({ where: { status: 'paid', ...(since ? { paid_at: { gte: since } } : {}) }, _sum: { amount: true } }),
  ]);
  return (received._sum.amount ?? 0) - (refunded._sum.amount ?? 0);
}
