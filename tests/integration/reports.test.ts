import { beforeEach, describe, expect, it } from 'vitest';
import { createPaymentMethod, createRaffle, createUser, prisma, resetDatabase } from './helpers';
import { loadMonthlyReport, monthlyCsv } from '../../src/lib/queries/reports';

beforeEach(resetDatabase);

describe('ingresos por mes', () => {
  it('un pago aprobado el último día a las 20:00 de Ecuador cuenta en ese mes', async () => {
    const [user, raffle, method] = [await createUser(), await createRaffle(), await createPaymentMethod()];
    // Primer instante de este mes en Ecuador (UTC-5), y cuatro horas antes
    const local = new Date(Date.now() - 5 * 3_600_000);
    const start = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1, 5);
    for (const [at, amount] of [[start - 4 * 3_600_000, 7], [start, 11]]) {
      await prisma.payment_transactions.create({ data: { user_id: user.id, payment_method_id: method.id, transaction_type: 'raffle_ticket', raffle_id: raffle.id, status: 'approved', amount, reviewed_at: new Date(at) } });
    }
    const rows = await loadMonthlyReport();
    expect(rows).toHaveLength(6);
    expect(rows.slice(-2).map((row) => row.received)).toEqual([7, 11]);
    expect(rows[5].month).toBe(local.toISOString().slice(0, 7));
    expect(monthlyCsv(rows)).toContain(`${rows[5].month}`);
  });

  it('separa lo vendido de lo que entró: un rechazo con dinero y un pago de más no son ventas', async () => {
    const [user, method] = [await createUser(), await createPaymentMethod()];
    const pay = (data: { status: string; amount: number; received_cents?: number; money_received?: boolean }) =>
      prisma.payment_transactions.create({ data: { user_id: user.id, payment_method_id: method.id, transaction_type: 'subscription', reviewed_at: new Date(), ...data } });
    await pay({ status: 'approved', amount: 10, received_cents: 1200 });
    await pay({ status: 'approved', amount: 10, received_cents: 600 });
    await pay({ status: 'rejected', amount: 5, received_cents: 500, money_received: true });
    expect((await loadMonthlyReport()).at(-1)).toMatchObject({ sold: 16, received: 23 });
  });
});
