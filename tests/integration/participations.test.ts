import { beforeEach, describe, expect, it } from 'vitest';
import { createPaymentMethod, createRaffle, createUser, prisma, resetDatabase } from './helpers';
import { loadParticipations, loadMyPayments, loadTodos } from '../../src/lib/queries/participations';

beforeEach(resetDatabase);

const DAY = 86_400_000;
const NOW = new Date();
const at = (ms: number) => new Date(NOW.getTime() + ms);

async function pay(userId: string, raffleId: string | null, status = 'approved', extra: Record<string, unknown> = {}) {
  const method = (await prisma.payment_methods.findFirst()) ?? (await createPaymentMethod());
  return prisma.payment_transactions.create({
    data: { user_id: userId, payment_method_id: method.id, transaction_type: raffleId ? 'raffle_ticket' : 'subscription', amount: 4, raffle_id: raffleId, status, metadata: { tickets_requested: 2 }, ...extra },
  });
}
const ticket = (userId: string, raffleId: string, number: string) => prisma.raffle_entries.create({ data: { raffle_id: raffleId, user_id: userId, ticket_number: number } });

describe('lo que la persona debe hacer', () => {
  it('primero el premio, luego la devolución y al final el pago rechazado', async () => {
    const user = await createUser();
    const raffle = await createRaffle();
    const rejected = await pay(user.id, raffle.id, 'rejected', { reviewed_at: at(-DAY), rejection_reason: 'No aparece en el banco' });
    const canceled = await createRaffle({ status: 'canceled' });
    const paid = await pay(user.id, canceled.id);
    await prisma.refunds.create({ data: { transaction_id: paid.id, user_id: user.id, raffle_id: canceled.id, amount: 4, reason: 'x' } });
    const drawn = await createRaffle({ status: 'drawn' });
    await prisma.winners.create({ data: { raffle_id: drawn.id, user_id: user.id, prize_position: 1, claim_deadline: at(3 * DAY) } });

    const todos = await loadTodos(user.id, NOW);
    expect(todos.map((todo) => todo.kind)).toEqual(['prize', 'refund', 'payment']);
    expect(todos[0].deadline).toBe(at(3 * DAY).toISOString());
    expect(todos[1].href).toBe(`/app/pagos/${paid.id}`);
    expect(todos[2]).toMatchObject({ href: `/app/pagos/${rejected.id}`, detail: expect.stringContaining('No aparece en el banco') });
    expect(await loadTodos((await createUser()).id, NOW)).toEqual([]);
  });

  it('no pide corregir un pago si ya no se puede volver a comprar', async () => {
    const user = await createUser();
    for (const extra of [{ status: 'closed' }, { status: 'active', end_date: at(-60_000) }, { automation_paused_at: at(-DAY) }]) {
      const raffle = await createRaffle(extra);
      await pay(user.id, raffle.id, 'rejected', { reviewed_at: at(-DAY) });
    }
    expect(await loadTodos(user.id, NOW)).toEqual([]);
  });

  it('calla lo ya resuelto: premio aceptado, devolución con cuenta, rechazo viejo, corregido o que ya se va a devolver', async () => {
    const user = await createUser();
    const [a, b, c] = [await createRaffle(), await createRaffle(), await createRaffle({ status: 'drawn' })];
    await pay(user.id, a.id, 'rejected', { reviewed_at: at(-8 * DAY) });
    await pay(user.id, b.id, 'rejected', { reviewed_at: at(-DAY), created_at: at(-2 * DAY) });
    await pay(user.id, b.id, 'pending', { created_at: at(-DAY / 2) });
    const received = await pay(user.id, a.id, 'rejected', { reviewed_at: at(-DAY), money_received: true });
    await prisma.refunds.create({ data: { transaction_id: received.id, user_id: user.id, amount: 4, reason: 'x', status: 'ready' } });
    await prisma.winners.create({ data: { raffle_id: c.id, user_id: user.id, status: 'accepted', claim_deadline: at(DAY) } });
    expect(await loadTodos(user.id, NOW)).toEqual([]);
  });
});

describe('mis participaciones', () => {
  it('reúne boletos y pagos del mismo sorteo, sin nada de otra persona ni la meta en cantidad', async () => {
    const [ana, beto, raffle] = [await createUser(), await createUser(), await createRaffle({ min_tickets: 40, prize_cost: 98765.43, pause_reason: 'interno', title: 'Moto' })];
    for (const [user, number] of [[ana, 'A1'], [ana, 'A2'], [beto, 'B1']] as const) await ticket(user.id, raffle.id, number);
    await pay(ana.id, raffle.id);
    await pay(ana.id, raffle.id, 'pending');
    await pay(beto.id, raffle.id);
    const page = await loadParticipations(ana.id, 'en-juego', 1, NOW);
    expect(page).toMatchObject({ total: 1, rows: [{ id: raffle.id, title: 'Moto', goalPercent: 7, stage: { current: 'sale' }, prize: null }] });
    expect(page.rows[0].tickets.map((row) => row.number)).toEqual(['A1', 'A2']);
    expect(page.rows[0].payments).toHaveLength(2);
    const json = JSON.stringify(page);
    expect(json).not.toMatch(/min_tickets|minTickets|98765|interno|B1/);
    expect(json).not.toContain(beto.id);
  });

  it('un pago en revisión sin boletos ya está en juego', async () => {
    const [user, raffle] = [await createUser(), await createRaffle()];
    await pay(user.id, raffle.id, 'pending');
    expect((await loadParticipations(user.id, 'en-juego', 1, NOW)).rows).toMatchObject([{ id: raffle.id, tickets: [], payments: [{ status: 'pending', tickets: 2 }] }]);
  });

  it('el cancelado va en terminados con el estado de su devolución', async () => {
    const [user, raffle] = [await createUser(), await createRaffle({ status: 'canceled', cancel_reason: 'No llegó a la meta' })];
    const payment = await pay(user.id, raffle.id);
    await prisma.refunds.create({ data: { transaction_id: payment.id, user_id: user.id, raffle_id: raffle.id, amount: 4, reason: 'x' } });
    expect((await loadParticipations(user.id, 'en-juego', 1, NOW)).total).toBe(0);
    expect((await loadParticipations(user.id, 'terminados', 1, NOW)).rows).toMatchObject([{ id: raffle.id, payments: [{ refund: 'requested' }] }]);
  });

  it('los pagos de boletos y planes salen juntos en Pagos, solo los propios', async () => {
    const [user, other] = [await createUser(), await createUser()];
    const mine = await pay(user.id, null, 'pending');
    await pay(other.id, null, 'pending');
    const ticket = await pay(user.id, (await createRaffle({ title: 'Moto' })).id);
    expect((await loadMyPayments(user.id, 1)).rows.map((row) => [row.id, row.raffle]).sort()).toEqual([[mine.id, null], [ticket.id, 'Moto']].sort());
    expect(JSON.stringify(await loadParticipations(user.id, 'en-juego', 1, NOW))).not.toContain(mine.id);
  });
});
