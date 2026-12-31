import { randomBytes, randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PASSWORD, actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase, uniqueReference } from './helpers';
import { decideAdjustment, requestAdjustment, requestWithdrawal, takeRefundAsBalance, updateBalanceSettings } from '../../src/lib/actions/balance';
import { correctPaymentAction } from '../../src/lib/actions/payment-corrections';
import { startPlanPurchaseAction, startRafflePurchaseAction, startTopupAction, submitProofAction } from '../../src/lib/actions/purchases';
import { dismissRefund } from '../../src/lib/actions/refunds';
import { deleteUser, suspendUser } from '../../src/lib/actions/admin';
import { SYSTEM_ACTOR } from '../../src/lib/audit';
import { balanceOf, moveBalance } from '../../src/lib/balance/ledger';
import { findMoneyProblems } from '../../src/lib/ops/money-check';
import { approveManualPayment, rejectManualPayment } from '../../src/lib/payments/approve-manual-payment';
import { loadMonthlyReport, loadNetIncome } from '../../src/lib/queries/reports';
import { cancelRaffle } from '../../src/lib/raffle/cancel';
import { raffleSales } from '../../src/lib/raffle/sales';
import { DEFAULT_BALANCE_SETTINGS, getBalanceSettings, saveBalanceSettings } from '../../src/lib/settings';

type Person = { id: string; email: string; role: string };
const ACCOUNT = { bankName: 'Banco Pichincha', accountType: 'savings', accountNumber: '2200123456' };
let methodId: string;
let staff: Person;
let admin: Person;
let buyer: Person;

beforeEach(async () => {
  await resetDatabase();
  vi.stubEnv('DATA_ENCRYPTION_KEY', randomBytes(32).toString('base64'));
  methodId = (await createPaymentMethod()).id;
  [staff, admin, buyer] = [await createUser('staff'), await createUser('admin'), await createUser()];
  await saveBalanceSettings({ ...DEFAULT_BALANCE_SETTINGS, enabled: true }, admin.id);
});

const balance = (person: Person = buyer) => balanceOf(prisma, person.id);
const requestTopup = async (cents: number, person: Person = buyer) => {
  actAs(person);
  const started = await startTopupAction({ paymentMethodId: methodId, cents });
  if (!started.success) return { error: started.error, id: '' };
  expect((await submitProofAction(started.purchase!.id, { reference: uniqueReference() })).success).toBe(true);
  return { error: undefined, id: started.purchase!.id };
};
const topup = async (cents: number, receivedCents = cents, person: Person = buyer) => {
  const { id, error } = await requestTopup(cents, person);
  expect(error).toBeUndefined();
  actAs(staff);
  const result = await approveManualPayment({ transactionId: id, receivedCents });
  expect(result.success, result.error).toBe(true);
  return id;
};
const buy = (raffleId: string, tickets: number, person: Person = buyer, attempt: string = randomUUID()) => {
  actAs(person);
  return startRafflePurchaseAction(raffleId, { balanceAttempt: attempt, tickets });
};
const correct = async (id: string, input: { kind: 'void'; moneyReceived: boolean } | { kind: 'amount'; receivedCents: number }) => {
  actAs(admin);
  const { updated_at } = await prisma.payment_transactions.findUniqueOrThrow({ where: { id } });
  return correctPaymentAction({ transactionId: id, version: updated_at.toISOString(), reason: 'Revisamos el banco otra vez', ...input });
};
const balanced = async () => expect(await findMoneyProblems()).toEqual([]);

describe('recargas', () => {
  it('acredita lo que llegó, sin pasar el máximo, y devuelve lo que sobra', async () => {
    await topup(2000, 1500);
    expect(await balance()).toBe(1500);
    const id = await topup(8000, 9000);
    expect(await balance()).toBe(10_000);
    expect(await prisma.refunds.findFirstOrThrow({ where: { transaction_id: id } })).toMatchObject({ amount: 5, status: 'requested', destination: 'bank' });
    expect((await requestTopup(500)).error).toMatch(/máximo/);
    await balanced();
  });

  it('valida el monto, permite una a la vez y no se acredita dos veces', async () => {
    actAs(buyer);
    for (const cents of [499, 10_001, 600.5, NaN, -500]) expect((await startTopupAction({ paymentMethodId: methodId, cents })).success, String(cents)).toBe(false);
    const { id } = await requestTopup(2000);
    expect((await requestTopup(1000)).error).toMatch(/en revisión/);
    actAs(staff);
    const results = await Promise.all([approveManualPayment({ transactionId: id }), approveManualPayment({ transactionId: id })]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(await balance()).toBe(2000);
  });

  it('rechazada no acredita nada; apagado no se ofrece y el equipo no recarga', async () => {
    const { id } = await requestTopup(2000);
    actAs(staff);
    await rejectManualPayment({ transactionId: id, rejectionReason: 'No está en el banco', moneyReceived: false });
    expect(await balance()).toBe(0);
    expect((await requestTopup(2000, staff)).error).toMatch(/equipo/);
    await saveBalanceSettings(DEFAULT_BALANCE_SETTINGS, admin.id);
    expect((await requestTopup(2000)).error).toMatch(/no están disponibles/);
    await balanced();
  });

  it('no es una venta ni la primera compra de la persona invitada; gastarla sí', async () => {
    const referrer = await createUser();
    const friend = await createUser('participant', { referredBy: referrer.id });
    await topup(2000, 2000, friend);
    expect(await prisma.referral_rewards.count()).toBe(0);
    expect((await loadMonthlyReport()).at(-1)).toMatchObject({ sold: 0, received: 20, net: 20 });

    const raffle = await createRaffle();
    expect((await buy(raffle.id, 5, friend)).success).toBe(true);
    expect(await prisma.referral_rewards.count()).toBe(1);
    // Se vendieron $10, pero al banco no entró nada nuevo
    expect((await loadMonthlyReport()).at(-1)).toMatchObject({ sold: 10, received: 20, net: 20 });
    expect(await loadNetIncome()).toBe(20);
    expect((await raffleSales(prisma, [raffle.id])).get(raffle.id)).toEqual({ tickets: 5, cents: 1000 });
  });
});

describe('compras con saldo', () => {
  it('cobra y entrega los boletos en el acto', async () => {
    await topup(2000);
    const raffle = await createRaffle();
    const bought = await buy(raffle.id, 3);
    expect(bought).toMatchObject({ success: true, purchase: { status: 'approved', amount: 6 }, paid: { balanceCents: 1400 } });
    expect(bought.paid!.numbers).toHaveLength(3);
    const payment = await prisma.payment_transactions.findUniqueOrThrow({ where: { id: bought.purchase!.id } });
    expect(payment).toMatchObject({ status: 'approved', received_cents: 600, reviewed_by: null });
    expect(await prisma.raffle_entries.count({ where: { payment_transaction_id: payment.id, entry_source: 'manual_purchase' } })).toBe(3);
    await balanced();
  });

  it('un doble toque cobra una sola vez y devuelve la misma compra', async () => {
    await topup(2000);
    const raffle = await createRaffle();
    const attempt = randomUUID();
    const results = await Promise.all([buy(raffle.id, 2, buyer, attempt), buy(raffle.id, 2, buyer, attempt), buy(raffle.id, 2, buyer, attempt)]);
    expect(results.every((result) => result.success)).toBe(true);
    expect(new Set(results.map((result) => result.paid!.numbers.join())).size).toBe(1);
    expect(await balance()).toBe(1600);
    expect(await prisma.raffle_entries.count()).toBe(2);
    // Otra persona no puede ver ni usar ese intento
    expect((await buy(raffle.id, 2, await createUser(), attempt)).success).toBe(false);
  });

  it('dos compras a la vez en sorteos distintos no gastan más de lo que hay', async () => {
    for (let i = 0; i < 10; i += 1) {
      const person = await createUser();
      await topup(1000, 1000, person);
      const raffles = [await createRaffle(), await createRaffle(), await createRaffle()];
      const results = await Promise.all(raffles.map((raffle) => buy(raffle.id, 3, person)));
      expect(results.filter((result) => result.success)).toHaveLength(1);
      expect(results.find((result) => !result.success)!.error).toMatch(/no alcanza/);
      expect(await balance(person)).toBe(400);
    }
    // Las que fallaron no dejaron nada a medias
    expect(await prisma.payment_transactions.count({ where: { transaction_type: 'raffle_ticket' } })).toBe(10);
    expect(await prisma.raffle_entries.count()).toBe(30);
    await balanced();
  });

  it('respeta el máximo por persona, el sorteo cerrado y el saldo apagado sin cobrar', async () => {
    await topup(5000);
    const limited = await createRaffle({ max_entries_per_user: 2 });
    expect((await buy(limited.id, 3)).error).toMatch(/Solo puedes solicitar 2/);
    const closed = await createRaffle({ end_date: new Date(Date.now() - 1000) });
    expect((await buy(closed.id, 1)).success).toBe(false);
    const raffle = await createRaffle();
    await saveBalanceSettings(DEFAULT_BALANCE_SETTINGS, admin.id);
    expect((await buy(raffle.id, 1)).error).toMatch(/no se puede pagar con saldo/);
    expect(await balance()).toBe(5000);
  });

  it('usa los descuentos y paga planes', async () => {
    await topup(5000);
    await prisma.discount_codes.create({ data: { code: 'REF-SALDO', discount_type: 'percent', value: 10, max_uses: 1, valid_until: new Date(Date.now() + 86_400_000), owner_user_id: buyer.id, source: 'referral' } });
    const plan = await prisma.plans.create({ data: { name: 'Oro', price: 10, currency: 'USD', interval: 'month', is_active: true } });
    actAs(buyer);
    const bought = await startPlanPurchaseAction(plan.id, { balanceAttempt: randomUUID(), amount: 9 });
    expect(bought).toMatchObject({ success: true, purchase: { status: 'approved', amount: 9 }, paid: { balanceCents: 4100, numbers: [] } });
    expect(await prisma.subscriptions.count({ where: { user_id: buyer.id, status: 'active' } })).toBe(1);
    expect((await prisma.discount_redemptions.findFirstOrThrow()).status).toBe('confirmed');
    await balanced();
  });
});

describe('devoluciones', () => {
  it('lo pagado con saldo vuelve al saldo al cancelar, también si se cancelan dos sorteos a la vez', async () => {
    const people = [buyer, await createUser(), await createUser(), await createUser()];
    const raffles = [await createRaffle(), await createRaffle()];
    for (const person of people) await topup(2000, 2000, person);
    // En orden inverso en cada sorteo: sin un orden fijo al devolver, se bloquearían entre sí
    for (const person of people) await buy(raffles[0].id, 2, person);
    for (const person of [...people].reverse()) await buy(raffles[1].id, 3, person);
    await Promise.all(raffles.map((raffle) => prisma.$transaction((tx) => cancelRaffle(tx, { raffleId: raffle.id, reason: 'No llegamos a la meta', actor: SYSTEM_ACTOR, now: new Date() }), { timeout: 20_000 })));
    for (const person of people) expect(await balance(person)).toBe(2000);
    expect(await prisma.refunds.count({ where: { status: 'paid', destination: 'balance' } })).toBe(8);
    expect((await loadMonthlyReport()).at(-1)).toMatchObject({ refunded: 0, net: 80 });
    await balanced();
  });

  it('una devolución de transferencia se puede pasar al saldo una vez, y no si ya dio su cuenta', async () => {
    const id = await topup(10_000, 12_000);
    const refund = await prisma.refunds.findFirstOrThrow({ where: { transaction_id: id } });
    actAs(buyer);
    expect((await takeRefundAsBalance(refund.id)).error).toMatch(/máximo/);
    expect((await prisma.refunds.findUniqueOrThrow({ where: { id: refund.id } })).status).toBe('requested');
    await buy((await createRaffle()).id, 20);
    actAs(await createUser());
    expect((await takeRefundAsBalance(refund.id)).success).toBe(false);
    actAs(buyer);
    const results = await Promise.all([takeRefundAsBalance(refund.id), takeRefundAsBalance(refund.id)]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(await balance()).toBe(8000);

    const other = await createUser();
    const second = await prisma.refunds.findFirstOrThrow({ where: { transaction_id: await topup(10_000, 12_000, other) } });
    await prisma.refunds.update({ where: { id: second.id }, data: { status: 'ready' } });
    await buy((await createRaffle()).id, 20, other);
    actAs(other);
    expect((await takeRefundAsBalance(second.id)).success).toBe(false);
    await balanced();
  });
});

describe('retiros', () => {
  it('sale del saldo al pedirlo, uno a la vez, y vuelve si se descarta', async () => {
    await topup(2000);
    actAs(buyer);
    expect((await requestWithdrawal({ ...ACCOUNT, cents: 2001 })).error).toMatch(/hasta \$20,00/);
    const results = await Promise.all([requestWithdrawal({ ...ACCOUNT, cents: 1500 }), requestWithdrawal({ ...ACCOUNT, cents: 500 })]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    const refund = await prisma.refunds.findFirstOrThrow({ where: { transaction_id: null } });
    expect(refund.status).toBe('ready');
    expect(refund.account_number_enc).not.toContain('2200123456');
    await balanced();
    actAs(admin);
    expect((await dismissRefund(refund.id, 'El banco rechazó la cuenta')).success).toBe(true);
    expect((await dismissRefund(refund.id, 'El banco rechazó la cuenta')).success).toBe(false);
    expect(await balance()).toBe(2000);
    await balanced();
  });

  it('se puede con la cuenta suspendida y con el saldo apagado; con historial la cuenta no se elimina', async () => {
    await topup(2000);
    await saveBalanceSettings(DEFAULT_BALANCE_SETTINGS, admin.id);
    actAs(admin);
    expect((await deleteUser(buyer.id)).success).toBe(false);
    expect((await suspendUser(buyer.id, 'review', null)).success).toBe(true);
    const { session_version } = await prisma.users.findUniqueOrThrow({ where: { id: buyer.id } });
    actAs(buyer, session_version);
    const result = await requestWithdrawal({ ...ACCOUNT, cents: 2000 });
    expect(result.success, result.error).toBe(true);
    expect(await balance()).toBe(0);
  });
});

describe('correcciones y ajustes', () => {
  it('anular una recarga quita el saldo; si ya lo gastó, primero hay que deshacer la compra', async () => {
    const id = await topup(2000);
    const bought = await buy((await createRaffle()).id, 5);
    expect((await correct(id, { kind: 'void', moneyReceived: false })).error).toMatch(/ya usó parte/);
    expect(await balance()).toBe(1000);
    expect((await correct(bought.purchase!.id, { kind: 'void', moneyReceived: false })).error).toMatch(/Se pagó con saldo/);
    expect((await correct(bought.purchase!.id, { kind: 'void', moneyReceived: true })).success).toBe(true);
    expect(await balance()).toBe(2000);
    expect((await correct(id, { kind: 'void', moneyReceived: false })).success).toBe(true);
    expect(await balance()).toBe(0);
    await balanced();
  });

  it('corregir el monto de una recarga mueve la diferencia', async () => {
    const id = await topup(2000);
    expect((await correct(id, { kind: 'amount', receivedCents: 200 })).success).toBe(true);
    expect(await balance()).toBe(200);
    expect((await correct(id, { kind: 'amount', receivedCents: 2500 })).success).toBe(true);
    expect(await balance()).toBe(2500);
    await balanced();
  });

  it('un ajuste necesita a otra persona y se aplica una sola vez', async () => {
    const input = { userId: buyer.id, cents: 500, reason: 'Compensación por la demora' };
    actAs(admin);
    expect((await requestAdjustment(input)).error).toMatch(/otra persona/);
    const second = await createUser('admin');
    expect((await requestAdjustment({ ...input, userId: admin.id })).error).toMatch(/propio saldo/);
    expect((await requestAdjustment({ ...input, cents: -500 })).error).toMatch(/más de lo que tiene/);
    expect((await requestAdjustment(input)).success).toBe(true);
    const { id } = await prisma.balance_adjustments.findFirstOrThrow();
    expect((await decideAdjustment(id, true)).error).toMatch(/Lo pediste tú/);
    actAs(staff);
    expect((await decideAdjustment(id, true)).success).toBe(false);
    expect(await balance()).toBe(0);
    actAs(second);
    const results = await Promise.all([decideAdjustment(id, true), decideAdjustment(id, true)]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(await balance()).toBe(500);
    await balanced();
  });
});

describe('protecciones de la base', () => {
  it('impide negativos, claves repetidas y cambiar o borrar movimientos; la revisión diaria detecta un saldo alterado', async () => {
    await topup(1000);
    await expect(prisma.balance_accounts.update({ where: { user_id: buyer.id }, data: { cents: -1 } })).rejects.toThrow();
    await expect(prisma.balance_movements.updateMany({ data: { cents: 5 } })).rejects.toThrow(/no se modifican/);
    await expect(prisma.balance_movements.deleteMany()).rejects.toThrow(/no se modifican/);
    const move = () => prisma.$transaction((tx) => moveBalance(tx, { userId: buyer.id, cents: 100, kind: 'adjustment', key: 'repetida' }));
    await move();
    await expect(move()).rejects.toThrow();
    expect(await balance()).toBe(1100);
    await balanced();
    await prisma.balance_accounts.update({ where: { user_id: buyer.id }, data: { cents: 9999 } });
    expect(await findMoneyProblems()).toMatchObject([{ paymentId: null, userId: buyer.id }]);
  });

  it('empieza apagado y encender pide consulta legal y contraseña', async () => {
    await prisma.app_settings.deleteMany();
    expect((await getBalanceSettings()).enabled).toBe(false);
    const on = { ...DEFAULT_BALANCE_SETTINGS, enabled: true };
    actAs(admin);
    expect((await updateBalanceSettings(on, PASSWORD)).error).toMatch(/consulta legal/);
    expect((await updateBalanceSettings({ ...on, legalConfirmed: true }, 'otra')).error).toMatch(/contraseña/);
    expect((await updateBalanceSettings({ ...on, legalConfirmed: true }, PASSWORD)).success).toBe(true);
    expect(await getBalanceSettings()).toEqual(on);
  });
});
