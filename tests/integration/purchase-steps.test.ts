import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase, uniqueReference } from './helpers';
import { cancelPurchaseAction, startPlanPurchaseAction, startRafflePurchaseAction, submitProofAction } from '../../src/lib/actions/purchases';
import type { User } from '../../src/lib/auth/get-user';
import { approveManualPayment, rejectManualPayment } from '../../src/lib/payments/approve-manual-payment';
import { PURCHASE_SELECT, expirePurchases, toPurchase } from '../../src/lib/payments/purchase';
import { submitProof } from '../../src/lib/payments/requests';
import { advanceRaffle } from '../../src/lib/raffle/lifecycle';
import { loadPayments } from '../../src/lib/queries/operations';
import { loadTodos } from '../../src/lib/queries/participations';

beforeEach(resetDatabase);

const HOUR = 3_600_000;

async function setup(raffleOverrides: Parameters<typeof createRaffle>[0] = {}) {
  const [staff, buyer, method, raffle] = [await createUser('staff'), await createUser(), await createPaymentMethod(), await createRaffle(raffleOverrides)];
  const start = async (tickets = 1, discountCode?: string) => {
    actAs(buyer);
    return startRafflePurchaseAction(raffle.id, { paymentMethodId: method.id, tickets, discountCode });
  };
  const send = (id: string, reference = uniqueReference()) => {
    actAs(buyer);
    return submitProofAction(id, { reference });
  };
  const approve = (id: string) => {
    actAs(staff);
    return approveManualPayment({ transactionId: id });
  };
  const row = (id: string) => (async () => {
    const { refunds, ...payment } = await prisma.payment_transactions.findUniqueOrThrow({ where: { id }, include: { refunds: true } });
    return { ...payment, refund: refunds[0] ?? null };
  })();
  /** Hace como si el plazo ya hubiera pasado y corre el proceso automático */
  const expire = async (id: string) => {
    await prisma.payment_transactions.update({ where: { id }, data: { expires_at: new Date(Date.now() - 1000) } });
    await expirePurchases(new Date());
  };
  const code = (data: { max_uses?: number; max_uses_per_user?: number } = {}) =>
    prisma.discount_codes.create({ data: { code: 'UNAVEZ', discount_type: 'fixed', value: 1, applies_to: 'all', ...data } });
  return { staff, buyer, method, raffle, start, send, approve, row, expire, code };
}

describe('la compra se registra antes de pagar', () => {
  it('guarda el total y la cuenta que vio, aunque después cambie el método', async () => {
    const { method, raffle, start } = await setup();
    const { purchase, existing } = await start(3);
    expect(existing).toBe(false);
    expect(purchase).toMatchObject({ status: 'awaiting', tickets: 3, amount: raffle.ticket_price! * 3 });
    const seen = purchase!.account;
    await prisma.payment_methods.update({ where: { id: method.id }, data: { name: 'Otro banco', config: {} } });
    expect(seen.config?.manual ?? seen.config?.qr).toBeTruthy();
    const stored = await prisma.payment_transactions.findUniqueOrThrow({ where: { id: purchase!.id }, select: PURCHASE_SELECT });
    expect(toPurchase(stored).account).toEqual(seen);
  });

  it('dos toques seguidos devuelven la misma compra', async () => {
    const { start } = await setup();
    const results = await Promise.all([start(2), start(2), start(2)]);
    expect(new Set(results.map((result) => result.purchase?.id)).size).toBe(1);
    expect(await prisma.payment_transactions.count()).toBe(1);
  });

  it('sin comprobante no llega al equipo; con comprobante sí', async () => {
    const { buyer, start, send } = await setup();
    const { purchase } = await start();
    const todos = await loadTodos(buyer.id, new Date());
    expect(todos.some((todo) => todo.kind === 'purchase' && todo.id === purchase!.id)).toBe(true);
    expect((await loadPayments({ status: 'all', page: 1 })).total).toBe(0);
    expect((await send(purchase!.id)).success).toBe(true);
    expect((await loadTodos(buyer.id, new Date())).some((todo) => todo.kind === 'purchase')).toBe(false);
    expect((await loadPayments({ status: 'pending', page: 1 })).total).toBe(1);
  });

  it('nadie envía ni cambia la compra de otra persona', async () => {
    const { start } = await setup();
    const { purchase } = await start();
    actAs(await createUser());
    expect((await submitProofAction(purchase!.id, { reference: uniqueReference() })).success).toBe(false);
    expect((await cancelPurchaseAction(purchase!.id)).success).toBe(false);
  });

  it('dos personas envían a la vez la misma referencia: solo entra una', async () => {
    const { buyer, method, raffle, start } = await setup();
    const first = await start();
    const other = await createUser();
    actAs(other);
    const second = await startRafflePurchaseAction(raffle.id, { paymentMethodId: method.id, tickets: 1 });
    const results = await Promise.allSettled([submitProof(buyer as User, first.purchase!.id, { reference: 'AB-1234' }), submitProof(other as User, second.purchase!.id, { reference: 'ab 1234' })]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  });
});

describe('cambiar y vencer', () => {
  it('al vencer o cambiarla suelta el cupo y el código', async () => {
    const { buyer, start, expire, code } = await setup({ max_entries_per_user: 2 });
    await code({ max_uses: 1 });
    const first = await start(2, 'UNAVEZ');
    actAs(buyer);
    expect((await cancelPurchaseAction(first.purchase!.id)).success).toBe(true);
    const second = await start(2, 'UNAVEZ');
    expect(second.success).toBe(true);
    await expire(second.purchase!.id);
    expect((await start(2, 'UNAVEZ')).success).toBe(true);
  });

  it('avisa una sola vez que venció', async () => {
    const { buyer, start, expire } = await setup();
    const { purchase } = await start();
    await expire(purchase!.id);
    await expirePurchases(new Date());
    expect(await prisma.notifications.count({ where: { user_id: buyer.id, title: 'Tu compra venció sin comprobante' } })).toBe(1);
  });

  it('un comprobante tardío sirve si todavía hay lugar', async () => {
    const { start, send, approve, row, expire } = await setup();
    const { purchase } = await start(2);
    await expire(purchase!.id);
    expect(await send(purchase!.id)).toMatchObject({ success: true, late: false });
    expect((await approve(purchase!.id)).success).toBe(true);
    expect(await prisma.raffle_entries.count()).toBe(2);
    expect((await row(purchase!.id)).refund).toBeNull();
  });

  it('un código de un solo uso no sirve en dos compras, aunque se cancele la primera', async () => {
    const { buyer, start, send, approve, row, code } = await setup();
    await code({ max_uses_per_user: 1 });
    const first = await start(1, 'UNAVEZ');
    actAs(buyer);
    await cancelPurchaseAction(first.purchase!.id);
    const second = await start(1, 'UNAVEZ');
    expect(await send(second.purchase!.id)).toMatchObject({ late: false });
    expect(await send(first.purchase!.id)).toMatchObject({ success: true, late: true });
    expect((await approve(first.purchase!.id)).success).toBe(true);
    expect((await approve(second.purchase!.id)).success).toBe(true);
    expect((await row(first.purchase!.id)).refund).not.toBeNull();
    expect(await prisma.raffle_entries.count()).toBe(1);
    expect(await prisma.discount_redemptions.count({ where: { status: 'confirmed' } })).toBe(1);
  });

  it('tampoco se pasa del máximo de boletos retomando una compra cambiada', async () => {
    const { buyer, start, send } = await setup({ max_entries_per_user: 2 });
    const first = await start(2);
    actAs(buyer);
    await cancelPurchaseAction(first.purchase!.id);
    const second = await start(2);
    await send(second.purchase!.id);
    expect(await send(first.purchase!.id)).toMatchObject({ success: true, late: true });
  });

  it('un plan con código ya usado también se devuelve', async () => {
    const { buyer, method, send, approve, row, code } = await setup();
    await code({ max_uses_per_user: 1 });
    const plan = await prisma.plans.create({ data: { name: 'Oro', price: 9 } });
    const start = () => {
      actAs(buyer);
      return startPlanPurchaseAction(plan.id, { paymentMethodId: method.id, discountCode: 'UNAVEZ' });
    };
    const first = await start();
    actAs(buyer);
    await cancelPurchaseAction(first.purchase!.id);
    const second = await start();
    await send(second.purchase!.id);
    expect(await send(first.purchase!.id)).toMatchObject({ late: true });
    expect((await approve(first.purchase!.id)).success).toBe(true);
    expect((await row(first.purchase!.id)).refund?.amount).toBe(8);
    expect(await prisma.subscriptions.count()).toBe(0);
  });
});

describe('cierre del sorteo', () => {
  it('espera a quien empezó a tiempo, pero no para siempre', async () => {
    const { raffle, start, row, expire } = await setup();
    const { purchase } = await start();
    await prisma.raffles.update({ where: { id: raffle.id }, data: { end_date: new Date(Date.now() - 1000) } });
    await advanceRaffle(raffle.id, new Date());
    expect(await advanceRaffle(raffle.id, new Date())).toBe('waiting_review');
    await expire(purchase!.id);
    expect((await row(purchase!.id)).status).toBe('expired');
    expect(await advanceRaffle(raffle.id, new Date())).not.toBe('waiting_review');
  });

  it('quien empezó a tiempo participa; quien envía después de vencer recibe su devolución', async () => {
    const { raffle, start, send, approve, row, expire } = await setup();
    const { purchase } = await start();
    await prisma.raffles.update({ where: { id: raffle.id }, data: { end_date: new Date(Date.now() - 1000), status: 'verifying' } });
    await expire(purchase!.id);
    expect(await send(purchase!.id)).toMatchObject({ success: true, late: true });
    expect((await approve(purchase!.id)).message).toMatch(/devolución/);
    expect((await row(purchase!.id)).refund).not.toBeNull();
    expect(await prisma.raffle_entries.count()).toBe(0);
  });

  it('el plazo nunca pasa del cierre, salvo media hora para quien llega al final', async () => {
    const { raffle, start } = await setup({ end_date: new Date(Date.now() + 5 * HOUR) });
    expect(new Date((await start()).purchase!.expiresAt!).getTime()).toBe(raffle.end_date!.getTime());
  });
});

describe('corregir un comprobante rechazado', () => {
  it('se envía otra vez sin comprar de nuevo y avisa los dos rechazos', async () => {
    const { staff, buyer, start, send, approve } = await setup();
    const { purchase } = await start();
    for (const attempt of [1, 2]) {
      expect((await send(purchase!.id)).success, `envío ${attempt}`).toBe(true);
      actAs(staff);
      await rejectManualPayment({ transactionId: purchase!.id, rejectionReason: 'No se lee', moneyReceived: false });
    }
    expect(await prisma.notifications.count({ where: { user_id: buyer.id, message: { contains: 'No se lee' } } })).toBe(2);
    await send(purchase!.id);
    expect((await approve(purchase!.id)).success).toBe(true);
    expect(await prisma.raffle_entries.count()).toBe(1);
  });

  it('si el dinero llegó y se devuelve, ya no se corrige', async () => {
    const { staff, start, send } = await setup();
    const { purchase } = await start();
    await send(purchase!.id);
    actAs(staff);
    await rejectManualPayment({ transactionId: purchase!.id, rejectionReason: 'Monto distinto', moneyReceived: true });
    expect((await send(purchase!.id)).success).toBe(false);
  });
});

it('con la cuenta suspendida se puede enviar el comprobante de lo ya pagado, pero no empezar otra compra', async () => {
  const { buyer, start, send } = await setup();
  const { purchase } = await start();
  await prisma.users.update({ where: { id: buyer.id }, data: { suspended_at: new Date() } });
  expect((await send(purchase!.id)).success).toBe(true);
  expect((await start()).success).toBe(false);
});
