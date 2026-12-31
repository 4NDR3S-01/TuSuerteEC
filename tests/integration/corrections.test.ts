import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase, uniqueReference } from './helpers';
import { buyPlan, buyTickets } from './purchases';
import { correctPaymentAction } from '../../src/lib/actions/payment-corrections';
import { approveManualPayment, rejectManualPayment } from '../../src/lib/payments/approve-manual-payment';
import { cancelRaffle } from '../../src/lib/raffle/cancel';
import { raffleSales } from '../../src/lib/raffle/sales';
import { processSubscriptions } from '../../src/lib/subscriptions/lifecycle';

beforeEach(resetDatabase);

const REASON = 'Se aprobó con el comprobante de otra persona';

async function setup(raffleOverrides: Parameters<typeof createRaffle>[0] = {}) {
  const [admin, staff, buyer, method] = [await createUser('admin'), await createUser('staff'), await createUser(), await createPaymentMethod()];
  const raffle = await createRaffle({ ticket_price: 2, ...raffleOverrides });
  const buy = async (tickets = 5) => {
    actAs(buyer);
    return (await buyTickets(raffle.id, { paymentMethodId: method.id, reference: uniqueReference(), tickets })).transactionId!;
  };
  const approve = (id: string, extra: { receivedCents?: number; acceptPartial?: boolean } = {}) => {
    actAs(staff);
    return approveManualPayment({ transactionId: id, ...extra });
  };
  const reject = (id: string, moneyReceived: boolean, receivedCents?: number) => {
    actAs(staff);
    return rejectManualPayment({ transactionId: id, rejectionReason: 'No corresponde', moneyReceived, receivedCents });
  };
  const row = (id: string) => prisma.payment_transactions.findUniqueOrThrow({ where: { id }, include: { refunds: { orderBy: { created_at: 'asc' } } } });
  const live = () => prisma.raffle_entries.count({ where: { raffle_id: raffle.id, excluded_at: null } });
  type Change = { kind: 'void'; moneyReceived: boolean } | { kind: 'reopen' } | { kind: 'amount'; receivedCents: number };
  const correct = async (id: string, change: Change, { as = admin, version }: { as?: typeof admin; version?: string } = {}) => {
    const seen = version ?? (await row(id)).updated_at.toISOString();
    actAs(as);
    return correctPaymentAction({ transactionId: id, version: seen, reason: REASON, ...change });
  };
  return { admin, staff, buyer, method, raffle, buy, approve, reject, row, live, correct };
}

describe('monto recibido al revisar', () => {
  it('si llega de más, da todo y devuelve el excedente', async () => {
    const { buy, approve, row, live, raffle } = await setup();
    const id = await buy(5);
    expect((await approve(id, { receivedCents: 1250 })).message).toMatch(/devolución/);
    expect(await live()).toBe(5);
    const payment = await row(id);
    expect(payment.received_cents).toBe(1250);
    expect(payment.refunds.map((refund) => refund.amount)).toEqual([2.5]);
    expect((await raffleSales(prisma, [raffle.id])).get(raffle.id)).toEqual({ tickets: 5, cents: 1000 });
  });

  it('si llega de menos, no aprueba sin elegir; luego emite lo cubierto y devuelve lo que sobra', async () => {
    const { buy, approve, row, live, raffle } = await setup();
    const id = await buy(5);
    expect((await approve(id, { receivedCents: 650 })).error).toMatch(/menos/);
    expect(await live()).toBe(0);
    expect((await approve(id, { receivedCents: 650, acceptPartial: true })).success).toBe(true);
    expect(await live()).toBe(3);
    expect((await row(id)).refunds.map((refund) => refund.amount)).toEqual([0.5]);
    expect((await raffleSales(prisma, [raffle.id])).get(raffle.id)).toEqual({ tickets: 3, cents: 600 });
  });

  it('si no alcanza ni para un boleto o es un plan, no se aprueba', async () => {
    const { buyer, method, buy, approve } = await setup();
    expect((await approve(await buy(5), { receivedCents: 199, acceptPartial: true })).error).toMatch(/ni para un boleto/);
    const plan = await prisma.plans.create({ data: { name: 'Oro', price: 9.99 } });
    actAs(buyer);
    const { transactionId } = await buyPlan(plan.id, { paymentMethodId: method.id, reference: uniqueReference() });
    expect((await approve(transactionId!, { receivedCents: 998, acceptPartial: true })).error).toMatch(/plan/);
    expect((await approve(transactionId!, { receivedCents: 999 })).success).toBe(true);
  });

  it('al rechazar devuelve lo que llegó, no lo que costaba', async () => {
    const { buy, reject, row } = await setup();
    const id = await buy(5);
    await reject(id, true, 5000);
    expect((await row(id)).refunds.map((refund) => refund.amount)).toEqual([50]);
  });

  it('no acepta montos imposibles', async () => {
    const { buy, approve } = await setup();
    const id = await buy(1);
    for (const receivedCents of [0, -5, 1.5, NaN, 1e12]) expect((await approve(id, { receivedCents })).success, String(receivedCents)).toBe(false);
  });

  it('si después se cancela el sorteo, devuelve el resto y nunca más de lo recibido', async () => {
    const { admin, buy, approve, row, raffle } = await setup();
    const id = await buy(5);
    await approve(id, { receivedCents: 1250 });
    await prisma.refunds.updateMany({ data: { status: 'paid' } });
    await prisma.$transaction((tx) => cancelRaffle(tx, { raffleId: raffle.id, reason: 'Falta de quorum', actor: { id: admin.id, role: 'admin' }, now: new Date() }));
    expect((await row(id)).refunds.map((refund) => refund.amount)).toEqual([2.5, 10]);
  });

  it('una segunda devolución sin transferir se suma a la primera y conserva la cuenta', async () => {
    const { buyer, buy, approve, row, correct } = await setup();
    const id = await buy(5);
    await approve(id, { receivedCents: 1250 });
    const seen = new Date(Date.now() - 60_000);
    await prisma.refunds.updateMany({ data: { status: 'ready', ready_at: seen, bank_name: 'Banco', account_type: 'savings', account_last4: '1234' } });
    expect((await correct(id, { kind: 'void', moneyReceived: true })).success).toBe(true);
    const { refunds } = await row(id);
    expect(refunds.map((refund) => [refund.amount, refund.status, refund.account_last4])).toEqual([[12.5, 'ready', '1234']]);
    expect(refunds[0].ready_at!.getTime()).toBeGreaterThan(seen.getTime());
    const last = await prisma.notifications.findFirstOrThrow({ where: { user_id: buyer.id, title: 'Tienes una devolución pendiente' }, orderBy: { created_at: 'desc' } });
    expect(last.message).toMatch(/12,50.*ya nos diste/);
  });
});

describe('anular una aprobación', () => {
  it('quita los boletos, devuelve el dinero y la persona puede volver a comprar', async () => {
    const { buy, approve, row, live, correct, raffle, buyer } = await setup({ max_entries_per_user: 5 });
    const id = await buy(5);
    await approve(id);
    expect(await correct(id, { kind: 'void', moneyReceived: true })).toMatchObject({ success: true });
    const payment = await row(id);
    expect(payment).toMatchObject({ status: 'rejected', money_received: true });
    expect(payment.refunds.map((refund) => refund.amount)).toEqual([10]);
    expect(await live()).toBe(0);
    expect((await raffleSales(prisma, [raffle.id])).get(raffle.id)).toEqual({ tickets: 0, cents: 0 });
    expect(await prisma.notifications.count({ where: { user_id: buyer.id, title: 'Corregimos un pago tuyo' } })).toBe(1);
    const again = await buy(5);
    expect((await approve(again)).success).toBe(true);
    // Los números anulados no se repiten
    expect(await prisma.raffle_entries.count({ where: { raffle_id: raffle.id } })).toBe(10);
    expect((await raffleSales(prisma, [raffle.id])).get(raffle.id)).toEqual({ tickets: 5, cents: 1000 });
  });

  it('si el dinero no llegó, no se devuelve nada; reabierto y aprobado vuelve a contar', async () => {
    const { buy, approve, row, live, correct, raffle, admin } = await setup();
    const id = await buy(2);
    await approve(id);
    await correct(id, { kind: 'void', moneyReceived: false });
    expect(await row(id)).toMatchObject({ money_received: false, received_cents: null, refunds: [] });
    expect((await correct(id, { kind: 'reopen' })).success).toBe(true);
    expect((await approve(id)).success).toBe(true);
    expect(await live()).toBe(2);
    expect((await raffleSales(prisma, [raffle.id])).get(raffle.id)).toEqual({ tickets: 2, cents: 400 });
    // Los boletos anulados antes no impiden devolver el pago si se cancela
    await prisma.$transaction((tx) => cancelRaffle(tx, { raffleId: raffle.id, reason: 'Falta de quorum', actor: { id: admin.id, role: 'admin' }, now: new Date() }));
    expect((await row(id)).refunds.map((refund) => refund.amount)).toEqual([4]);
  });

  it('con la lista cerrada ya no se quitan boletos', async () => {
    const { buy, approve, live, correct, raffle } = await setup();
    const id = await buy(1);
    await approve(id);
    await prisma.raffles.update({ where: { id: raffle.id }, data: { status: 'closed' } });
    expect((await correct(id, { kind: 'void', moneyReceived: true })).error).toMatch(/ya se cerró/);
    expect(await live()).toBe(1);
    expect(await prisma.payment_corrections.count()).toBe(0);
  });

  it('un plan anulado termina y saca sus boletos gratis; si hay otro pagado después, primero ese', async () => {
    const { buyer, method, approve, correct, raffle, live } = await setup({ entry_mode: 'hybrid' });
    const [silver, gold] = [await prisma.plans.create({ data: { name: 'Plata', price: 5 } }), await prisma.plans.create({ data: { name: 'Oro', price: 9 } })];
    const pay = async (planId: string) => {
      actAs(buyer);
      const { transactionId } = await buyPlan(planId, { paymentMethodId: method.id, reference: uniqueReference() });
      await approve(transactionId!);
      return transactionId!;
    };
    const first = await pay(silver.id);
    const second = await pay(gold.id);
    expect(await live()).toBe(1);
    expect((await correct(first, { kind: 'void', moneyReceived: true })).error).toMatch(/otro plan/);
    expect((await correct(second, { kind: 'void', moneyReceived: true })).success).toBe(true);
    expect(await live()).toBe(1);
    expect((await correct(first, { kind: 'void', moneyReceived: true })).success).toBe(true);
    expect(await prisma.subscriptions.count({ where: { status: { in: ['active', 'scheduled'] } } })).toBe(0);
    await processSubscriptions(new Date());
    expect(await prisma.raffle_entries.count({ where: { raffle_id: raffle.id, excluded_at: null } })).toBe(0);
  });

  it('anular una renovación conserva lo que ya estaba pagado', async () => {
    const { buyer, method, approve, correct } = await setup();
    const plan = await prisma.plans.create({ data: { name: 'Plata', price: 5 } });
    const ids: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      actAs(buyer);
      ids.push((await buyPlan(plan.id, { paymentMethodId: method.id, reference: uniqueReference() })).transactionId!);
      await approve(ids[i]);
    }
    const [firstPeriod] = await prisma.subscription_periods.findMany({ orderBy: { starts_at: 'asc' } });
    expect((await correct(ids[1], { kind: 'void', moneyReceived: false })).success).toBe(true);
    const [subscription] = await prisma.subscriptions.findMany();
    expect(subscription).toMatchObject({ status: 'active', current_period_end: firstPeriod.ends_at });
  });
});

describe('volver a revisar un rechazo', () => {
  it('cierra la devolución sin pagar y vuelve a la lista', async () => {
    const { buy, approve, reject, row, correct, live } = await setup();
    const id = await buy(2);
    await reject(id, true);
    expect((await correct(id, { kind: 'reopen' })).success).toBe(true);
    expect(await row(id)).toMatchObject({ status: 'pending', is_late: false, money_received: null });
    expect((await row(id)).refunds[0].status).toBe('dismissed');
    expect((await approve(id)).success).toBe(true);
    expect(await live()).toBe(2);
  });

  it('con la devolución ya pagada, no', async () => {
    const { buy, reject, correct } = await setup();
    const id = await buy(2);
    await reject(id, true);
    await prisma.refunds.updateMany({ data: { status: 'paid' } });
    expect((await correct(id, { kind: 'reopen' })).error).toMatch(/Ya devolvimos/);
  });

  it('si el sorteo ya cerró, el dinero no se pierde: al aprobar se devuelve', async () => {
    const { buy, approve, reject, row, correct, raffle } = await setup();
    const id = await buy(2);
    await reject(id, false);
    await prisma.raffles.update({ where: { id: raffle.id }, data: { status: 'closed' } });
    expect((await correct(id, { kind: 'reopen' })).message).toMatch(/ya no cabe/);
    expect((await approve(id)).success).toBe(true);
    expect((await row(id)).refunds.map((refund) => refund.amount)).toEqual([4]);
  });
});

describe('corregir el monto', () => {
  it('si llegó más, devuelve la diferencia; si llegó menos, reduce lo que falta devolver', async () => {
    const { buy, approve, row, correct } = await setup();
    const id = await buy(5);
    await approve(id);
    expect((await correct(id, { kind: 'amount', receivedCents: 1500 })).success).toBe(true);
    expect((await row(id)).refunds.map((refund) => refund.amount)).toEqual([5]);
    expect((await correct(id, { kind: 'amount', receivedCents: 1200 })).success).toBe(true);
    expect((await row(id)).refunds.map((refund) => [refund.amount, refund.status])).toEqual([[2, 'requested']]);
    expect((await correct(id, { kind: 'amount', receivedCents: 1000 })).success).toBe(true);
    expect((await row(id)).refunds[0].status).toBe('dismissed');
    expect((await correct(id, { kind: 'amount', receivedCents: 900 })).error).toMatch(/no alcanza/);
    expect((await row(id)).received_cents).toBe(1000);
  });

  it('quien paga con la pantalla vieja no transfiere el monto anterior', async () => {
    const { buy, approve, row, correct } = await setup();
    const id = await buy(5);
    await approve(id, { receivedCents: 1500 });
    const seen = new Date(Date.now() - 60_000);
    await prisma.refunds.updateMany({ data: { status: 'ready', ready_at: seen, bank_name: 'Banco', account_type: 'savings', account_last4: '1234' } });
    await correct(id, { kind: 'amount', receivedCents: 1200 });
    expect((await row(id)).refunds[0]).toMatchObject({ amount: 2, status: 'ready' });
    expect((await row(id)).refunds[0].ready_at!.getTime()).toBeGreaterThan(seen.getTime());
  });
});

describe('quién corrige y qué queda', () => {
  it('dos administradores a la vez: solo uno lo logra', async () => {
    const { admin, buy, approve, row, correct } = await setup();
    const id = await buy(5);
    await approve(id);
    const version = (await row(id)).updated_at.toISOString();
    actAs(admin);
    const results = await Promise.all([
      correctPaymentAction({ transactionId: id, version, reason: REASON, kind: 'void', moneyReceived: true }),
      correctPaymentAction({ transactionId: id, version, reason: REASON, kind: 'void', moneyReceived: false }),
      correctPaymentAction({ transactionId: id, version, reason: REASON, kind: 'amount', receivedCents: 2000 }),
    ]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(results.filter((result) => /cambió mientras/.test(result.error ?? ''))).toHaveLength(2);
    expect(await prisma.payment_corrections.count()).toBe(1);
    expect((await correct(id, { kind: 'reopen' }, { version })).error).toMatch(/cambió mientras/);
  });

  it('el equipo no corrige, ni nadie su propio pago', async () => {
    const { staff, buyer, buy, approve, correct } = await setup();
    const id = await buy(1);
    await approve(id);
    expect((await correct(id, { kind: 'void', moneyReceived: true }, { as: staff })).success).toBe(false);
    await prisma.profiles.update({ where: { id: buyer.id }, data: { role: 'admin' } });
    expect((await correct(id, { kind: 'void', moneyReceived: true }, { as: { ...buyer, role: 'admin' } })).error).toMatch(/propio/);
  });

  it('la base no deja cambiar ni borrar una corrección', async () => {
    const { buy, approve, correct } = await setup();
    const id = await buy(1);
    await approve(id);
    await correct(id, { kind: 'void', moneyReceived: false });
    const [saved] = await prisma.payment_corrections.findMany();
    expect(saved).toMatchObject({ kind: 'void', reason: REASON, before: { status: 'approved', tickets: ['000001'] }, after: { status: 'rejected', tickets: [] } });
    await expect(prisma.payment_corrections.update({ where: { id: saved.id }, data: { reason: 'otro' } })).rejects.toThrow();
    await expect(prisma.payment_corrections.delete({ where: { id: saved.id } })).rejects.toThrow();
  });
});
