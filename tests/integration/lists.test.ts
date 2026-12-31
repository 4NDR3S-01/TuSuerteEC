import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase } from './helpers';
import { approveManualPayment, rejectManualPayment } from '../../src/lib/payments/approve-manual-payment';
import { loadPayments, loadRefundsPage, loadWinnersPage } from '../../src/lib/queries/operations';

beforeEach(resetDatabase);

const at = (minutes: number) => new Date(Date.UTC(2027, 0, 1, 0, minutes));
let methodId: string;
beforeEach(async () => { methodId = (await createPaymentMethod()).id; });

const pay = (raffleId: string, userId: string, extra: object = {}) =>
  prisma.payment_transactions.create({ data: { user_id: userId, payment_method_id: methodId, transaction_type: 'raffle_ticket', amount: 2, raffle_id: raffleId, metadata: { tickets_requested: 1 }, ...extra } });

describe('lista de pagos', () => {
  it('filtra por sorteo y ordena los pendientes del más antiguo al más nuevo', async () => {
    const [moto, viaje, buyer] = [await createRaffle(), await createRaffle(), await createUser()];
    const second = await pay(moto.id, buyer.id, { created_at: at(5) });
    const first = await pay(moto.id, buyer.id, { created_at: at(1) });
    await pay(moto.id, buyer.id, { status: 'approved', reviewed_at: at(9) });
    await pay(viaje.id, buyer.id);
    const page = await loadPayments({ raffleId: moto.id, status: 'pending', page: 1 });
    expect(page.rows.map((row) => row.id)).toEqual([first.id, second.id]);
    expect(page).toMatchObject({ total: 2, page: 1, pages: 1, counts: { pending: 2, approved: 1, rejected: 0, all: 3 }, selected: null });
    expect((await loadPayments({ status: 'pending', page: 1 })).total).toBe(3);
  });

  it('primero el pago que puede detener un sorteo, aunque haya llegado después', async () => {
    const DAY = 86_400_000;
    const soon = await createRaffle({ status: 'verifying', end_date: new Date(Date.now() - DAY), review_hours: 25 });
    const [later, buyer] = [await createRaffle(), await createUser()];
    const old = await pay(later.id, buyer.id, { submitted_at: new Date(Date.now() - 2 * DAY) });
    const urgent = await pay(soon.id, buyer.id, { submitted_at: new Date() });
    const plan = await pay(later.id, buyer.id, { raffle_id: null, transaction_type: 'subscription', submitted_at: new Date() });
    const { rows } = await loadPayments({ status: 'pending', page: 1 });
    expect(rows.map((row) => row.id)).toEqual([urgent.id, plan.id, old.id]);
    expect(new Date(rows[0].due!).getTime() - Date.now()).toBeLessThan(3_700_000);
  });

  it('busca por nombre, cédula, correo y referencia', async () => {
    const [raffle, buyer, other] = [await createRaffle(), await createUser(), await createUser()];
    await prisma.profiles.update({ where: { id: buyer.id }, data: { full_name: 'María Quishpe' } });
    const mine = await pay(raffle.id, buyer.id, { receipt_reference: 'TRX-777' });
    await pay(raffle.id, other.id, { receipt_reference: 'OTRA-1' });
    const profile = await prisma.profiles.findUniqueOrThrow({ where: { id: buyer.id } });
    for (const q of ['quishpe', profile.id_number, profile.email, 'trx-777']) {
      expect((await loadPayments({ status: 'all', q, page: 1 })).rows.map((row) => row.id), q).toEqual([mine.id]);
    }
  });

  it('carga de 25 en 25, corrige páginas inexistentes y abre un pago de otra página', async () => {
    const [raffle, buyer] = [await createRaffle(), await createUser()];
    for (let i = 0; i < 27; i += 1) await pay(raffle.id, buyer.id, { created_at: at(i) });
    const last = await prisma.payment_transactions.findFirstOrThrow({ orderBy: { created_at: 'desc' } });
    const page = await loadPayments({ status: 'pending', page: 1, selected: last.id });
    expect(page.rows).toHaveLength(25);
    expect(page.pages).toBe(2);
    expect(page.selected!.id).toBe(last.id);
    expect(await loadPayments({ status: 'pending', page: 99 })).toMatchObject({ page: 2, rows: { length: 2 } });
    expect((await loadPayments({ status: 'pending', page: 1, selected: 'no-es-un-id' })).selected).toBeNull();
  });

  it('marca una referencia repetida aunque la otra solicitud esté en otra lista', async () => {
    const [raffle, buyer] = [await createRaffle(), await createUser()];
    await pay(raffle.id, buyer.id, { receipt_reference: 'REP-1', status: 'approved' });
    await pay(raffle.id, buyer.id, { receipt_reference: 'rep-1' });
    await pay(raffle.id, buyer.id, { receipt_reference: 'UNICA', created_at: at(1) });
    const { rows } = await loadPayments({ status: 'pending', page: 1 });
    expect(Object.fromEntries(rows.map((row) => [row.receipt_reference, row.duplicate]))).toEqual({ 'rep-1': true, UNICA: false });
  });

  it('si dos personas revisan a la vez, la segunda ve quién lo resolvió', async () => {
    const [raffle, buyer, one, two] = [await createRaffle(), await createUser(), await createUser('staff'), await createUser('admin')];
    await prisma.profiles.update({ where: { id: one.id }, data: { full_name: 'Rosa Vera' } });
    const { id } = await pay(raffle.id, buyer.id);
    actAs(one);
    expect((await approveManualPayment({ transactionId: id })).success).toBe(true);
    actAs(two);
    expect(await rejectManualPayment({ transactionId: id, rejectionReason: 'No llegó', moneyReceived: false })).toMatchObject({ success: false, resolvedBy: { name: 'Rosa Vera', status: 'approved' } });
    expect(await approveManualPayment({ transactionId: id })).toMatchObject({ success: false, resolvedBy: { name: 'Rosa Vera' } });
    expect(await prisma.raffle_entries.count()).toBe(1);
  });
});

describe('listas de ganadores y devoluciones', () => {
  it('ganadores: por sorteo, por situación y uno concreto', async () => {
    const [moto, viaje, buyer] = [await createRaffle({ status: 'drawn' }), await createRaffle({ status: 'drawn' }), await createUser()];
    const make = (raffle_id: string, status: string, prize_position = 1) => prisma.winners.create({ data: { raffle_id, user_id: buyer.id, status, prize_position } });
    const pending = await make(moto.id, 'pending_contact');
    const delivered = await make(moto.id, 'prize_delivered', 2);
    const lost = await make(viaje.id, 'forfeited');
    expect((await loadWinnersPage({ state: 'open', page: 1 })).rows.map((row) => row.id)).toEqual([pending.id]);
    const all = await loadWinnersPage({ raffleId: moto.id, state: 'all', page: 1 });
    expect(all.rows.map((row) => row.id)).toEqual([pending.id, delivered.id]);
    expect(all.counts).toMatchObject({ open: 1, delivered: 1, forfeited: 0, all: 2 });
    expect((await loadWinnersPage({ state: 'open', page: 1, selected: lost.id })).rows.map((row) => row.id)).toEqual([lost.id]);
  });

  it('devoluciones: nunca incluyen el número cifrado', async () => {
    const [raffle, buyer] = [await createRaffle(), await createUser()];
    const { id } = await pay(raffle.id, buyer.id, { status: 'approved' });
    const refund = await prisma.refunds.create({ data: { transaction_id: id, user_id: buyer.id, raffle_id: raffle.id, amount: 2, reason: 'x', status: 'ready', account_number_enc: 'SECRETO', account_last4: '1234' } });
    const page = await loadRefundsPage({ raffleId: raffle.id, state: 'ready', page: 1 });
    expect(page.rows.map((row) => row.id)).toEqual([refund.id]);
    expect(page.counts).toEqual({ ready: 1, requested: 0, paid: 0, dismissed: 0 });
    expect(JSON.stringify(page)).not.toContain('SECRETO');
    expect((await loadRefundsPage({ state: 'paid', page: 1, selected: refund.id })).rows).toHaveLength(1);
  });
});
