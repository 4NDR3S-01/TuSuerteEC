import { beforeEach, describe, expect, it } from 'vitest';
import { updateRaffle, type RaffleInput } from '../../src/lib/actions/admin';
import { getPublicRaffle } from '../../src/lib/queries/public';
import { advanceRaffle } from '../../src/lib/raffle/lifecycle';
import { raffleSales } from '../../src/lib/raffle/sales';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase, uniqueReference } from './helpers';

const DAY = 86_400_000;
beforeEach(resetDatabase);

/** Un pago aprobado con sus boletos, como los deja la revisión */
async function sale(raffleId: string, tickets: number, amount: number, start: number) {
  const user = await createUser();
  const method = (await prisma.payment_methods.findFirst()) ?? (await createPaymentMethod());
  const payment = await prisma.payment_transactions.create({ data: { user_id: user.id, raffle_id: raffleId, payment_method_id: method.id, transaction_type: 'raffle_ticket', amount, status: 'approved', receipt_reference: uniqueReference() } });
  await prisma.raffle_entries.createMany({ data: Array.from({ length: tickets }, (_, index) => ({ raffle_id: raffleId, user_id: user.id, payment_transaction_id: payment.id, ticket_number: String(start + index).padStart(6, '0') })) });
  return { user, payment };
}

const ended = (overrides = {}) => createRaffle({ status: 'verifying', entry_mode: 'tickets_only', ticket_price: 5, min_tickets: 4, min_amount_cents: 2000, end_date: new Date(Date.now() - 60_000), draw_date: new Date(Date.now() + 3 * DAY), ...overrides });

describe('meta de boletos y dinero', () => {
  it('con los boletos vendidos pero el dinero corto por descuentos, se posterga y luego se cancela', async () => {
    const raffle = await ended();
    await sale(raffle.id, 4, 19.99, 1);
    expect(await advanceRaffle(raffle.id, new Date())).toBe('postponed');
    await prisma.raffles.update({ where: { id: raffle.id }, data: { status: 'verifying', end_date: new Date(Date.now() - 60_000) } });
    expect(await advanceRaffle(raffle.id, new Date())).toBe('canceled');
  });

  it('cierra al cumplir las dos, y un sorteo anterior solo mira los boletos', async () => {
    const [both, old] = [await ended(), await ended({ min_amount_cents: null })];
    await sale(both.id, 4, 20, 1);
    await sale(old.id, 4, 0.04, 1);
    expect(await advanceRaffle(both.id, new Date())).toBe('closed');
    expect(await advanceRaffle(old.id, new Date())).toBe('closed');
  });

  it('resta devoluciones, ignora boletos de plan y excluidos, y suma en centavos exactos', async () => {
    const raffle = await createRaffle({ min_tickets: 10, min_amount_cents: 1000 });
    for (const [index, amount] of [0.1, 0.2, 0.3].entries()) await sale(raffle.id, 1, amount, index + 1);
    const refunded = await sale(raffle.id, 1, 8, 4);
    await prisma.refunds.create({ data: { transaction_id: refunded.payment.id, user_id: refunded.user.id, raffle_id: raffle.id, amount: 3, reason: 'Excedente' } });
    const excluded = await sale(raffle.id, 2, 10, 5);
    await prisma.raffle_entries.updateMany({ where: { payment_transaction_id: excluded.payment.id }, data: { excluded_at: new Date(), excluded_reason: 'x' } });
    await prisma.raffle_entries.create({ data: { raffle_id: raffle.id, user_id: refunded.user.id, ticket_number: '000009', entry_source: 'subscription' } });

    expect((await raffleSales(prisma, [raffle.id])).get(raffle.id)).toEqual({ tickets: 4, cents: 560 });
    const visible = await getPublicRaffle(raffle.id);
    expect(visible).toMatchObject({ goal_percent: 40 });
    expect(visible).not.toHaveProperty('min_amount_cents');
  });

  it('con participantes la meta de dinero solo baja, y no se agrega a un sorteo ya publicado', async () => {
    actAs(await createUser('admin'));
    const raffle = await createRaffle({ entry_mode: 'tickets_only', prize_category: 'other', ticket_price: 5, min_tickets: 4, min_amount_cents: 2000 });
    await sale(raffle.id, 1, 5, 1);
    const input = (overrides: Partial<RaffleInput>): RaffleInput => ({
      title: raffle.title, description: null, prize_description: raffle.prize_description, prize_category: 'other', photos: [], entry_mode: 'tickets_only', total_winners: 1, max_entries_per_user: null, ticket_price: 5, min_tickets: 4,
      start_date: raffle.start_date!.toISOString(), end_date: raffle.end_date!.toISOString(), draw_date: raffle.draw_date!.toISOString(), ...overrides,
    });
    expect((await updateRaffle(raffle.id, input({ min_amount: 20.01 }))).error).toMatch(/solo puede bajar/);
    expect((await updateRaffle(raffle.id, input({ min_amount: null }))).error).toMatch(/solo puede bajar/);
    expect((await updateRaffle(raffle.id, input({ min_amount: 15 }))).error).toBeNull();
    await prisma.raffles.update({ where: { id: raffle.id }, data: { min_amount_cents: null } });
    expect((await updateRaffle(raffle.id, input({ min_amount: 5 }))).error).toMatch(/solo de boletos/);
    expect((await updateRaffle(raffle.id, input({ min_amount: null }))).error).toBeNull();
  });
});
