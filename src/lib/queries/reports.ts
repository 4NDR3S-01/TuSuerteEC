import 'server-only';

import { toCsv } from '../csv';
import { prisma } from '../db';
import { fromCents, toCents } from '../payments/money';
import { FROM_BANK, MONEY_ARRIVED, RECEIVED_CENTS, REFUND_CENTS, sumReceived } from '../payments/totals';

export type MonthReport = { /** AAAA-MM */ month: string; /** Boletos y planes aprobados, con sus descuentos */ sold: number; /** Todo lo que llegó al banco, también lo que se va a devolver */ received: number; refunded: number; net: number; approved: number; tickets: number; signups: number };

/**
 * Últimos seis meses. "Recibido" incluye los pagos rechazados cuyo dinero sí llegó:
 * Una recarga entra al banco pero no es venta: se vende al gastar el saldo.
 * Así, al devolver los rechazados, el neto queda en cero. Los meses empiezan a la medianoche de Ecuador.
 */
export async function loadMonthlyReport(): Promise<MonthReport[]> {
  const rows = await prisma.$queryRaw<Array<{ month: string } & Record<'sold' | 'received' | 'refunded' | 'approved' | 'tickets' | 'signups', number | bigint | null>>>`
    WITH months AS (
      SELECT generate_series(date_trunc('month', now() AT TIME ZONE 'America/Guayaquil') - interval '5 months', date_trunc('month', now() AT TIME ZONE 'America/Guayaquil'), interval '1 month') AS month
    )
    SELECT to_char(m.month, 'YYYY-MM') AS month,
      (SELECT SUM(LEAST(ROUND(p.amount * 100)::int, ${RECEIVED_CENTS})) FROM payment_transactions p WHERE p.status IN ('approved','completed') AND p.transaction_type <> 'balance_topup' AND date_trunc('month', p.reviewed_at AT TIME ZONE 'America/Guayaquil') = m.month) AS sold,
      (SELECT SUM(${RECEIVED_CENTS}) FROM payment_transactions p WHERE ${MONEY_ARRIVED} AND ${FROM_BANK} AND date_trunc('month', p.reviewed_at AT TIME ZONE 'America/Guayaquil') = m.month) AS received,
      (SELECT SUM(${REFUND_CENTS}) FROM refunds r WHERE r.status = 'paid' AND r.destination = 'bank' AND date_trunc('month', r.paid_at AT TIME ZONE 'America/Guayaquil') = m.month) AS refunded,
      (SELECT COUNT(*) FROM payment_transactions p WHERE p.status IN ('approved','completed') AND p.transaction_type <> 'balance_topup' AND date_trunc('month', p.reviewed_at AT TIME ZONE 'America/Guayaquil') = m.month) AS approved,
      (SELECT COUNT(*) FROM raffle_entries e WHERE date_trunc('month', e.created_at AT TIME ZONE 'America/Guayaquil') = m.month) AS tickets,
      (SELECT COUNT(*) FROM profiles pr WHERE pr.role = 'participant' AND date_trunc('month', pr.created_at AT TIME ZONE 'America/Guayaquil') = m.month) AS signups
    FROM months m ORDER BY m.month`;
  return rows.map((row) => {
    const received = Number(row.received ?? 0) / 100;
    const refunded = Number(row.refunded ?? 0) / 100;
    return { month: row.month, sold: Number(row.sold ?? 0) / 100, received, refunded, net: fromCents(toCents(received) - toCents(refunded)), approved: Number(row.approved), tickets: Number(row.tickets), signups: Number(row.signups) };
  });
}

export function monthlyCsv(rows: MonthReport[]): string {
  return toCsv(
    ['Mes', 'Vendido', 'Recibido', 'Devuelto', 'Neto', 'Pagos aprobados', 'Boletos emitidos', 'Registros'],
    rows.map((row) => [row.month, row.sold.toFixed(2), row.received.toFixed(2), row.refunded.toFixed(2), row.net.toFixed(2), row.approved, row.tickets, row.signups]),
  );
}

/** Dinero recibido menos devoluciones pagadas, desde una fecha o en todo el historial */
export async function loadNetIncome(since?: Date): Promise<number> {
  const [received, refunded] = await Promise.all([
    sumReceived({ since }),
    prisma.refunds.aggregate({ where: { status: 'paid', destination: 'bank', ...(since ? { paid_at: { gte: since } } : {}) }, _sum: { amount: true } }),
  ]);
  return fromCents(toCents(received) - toCents(refunded._sum.amount ?? 0));
}
