import { beforeEach, describe, expect, it } from 'vitest';
import { PASSWORD, actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase, uniqueReference } from './helpers';
import { buyTickets } from './purchases';
import { registerUser } from '../../src/lib/actions/auth';
import { updateReferralSettings } from '../../src/lib/actions/admin-marketing';
import { correctPaymentAction } from '../../src/lib/actions/payment-corrections';
import { cancelPurchaseAction, startRafflePurchaseAction } from '../../src/lib/actions/purchases';
import { SYSTEM_ACTOR } from '../../src/lib/audit';
import { availableRewards } from '../../src/lib/marketing/discounts';
import { findMoneyProblems } from '../../src/lib/ops/money-check';
import { approveManualPayment, rejectManualPayment } from '../../src/lib/payments/approve-manual-payment';
import { loadMyReferrals } from '../../src/lib/queries/referrals';
import { cancelRaffle } from '../../src/lib/raffle/cancel';
import { DEFAULT_REFERRAL_SETTINGS, getReferralSettings, saveReferralSettings } from '../../src/lib/settings';

const DAY = 86_400_000;
type Person = { id: string; email: string; role: string };
let methodId: string;
let staff: Person;
let codes = 0;

beforeEach(async () => {
  await resetDatabase();
  methodId = (await createPaymentMethod()).id;
  staff = await createUser('staff');
});

const give = (owner: Person, days = 30, data: { value?: number; source?: string } = {}) => {
  codes += 1;
  return prisma.discount_codes.create({
    data: { code: `REF-T${codes}`, discount_type: 'percent', value: 10, applies_to: 'all', max_uses: 1, max_uses_per_user: 1, valid_until: new Date(Date.now() + days * DAY), owner_user_id: owner.id, source: 'referral', ...data },
  });
};
const buy = (buyer: Person, raffleId: string, tickets: number, extra: { discountCode?: string; useRewards?: boolean; amount?: number } = {}) => {
  actAs(buyer);
  return buyTickets(raffleId, { paymentMethodId: methodId, reference: uniqueReference(), tickets, ...extra });
};
const approve = async (transactionId: string) => {
  actAs(staff);
  const result = await approveManualPayment({ transactionId });
  expect(result.success, result.error).toBe(true);
};
const uses = (transactionId: string) => prisma.discount_redemptions.findMany({ where: { transaction_id: transactionId }, orderBy: { amount: 'desc' }, select: { code_id: true, status: true, amount: true } });

describe('compra con varios descuentos', () => {
  it('suma los que vencen antes hasta el tope y guarda los demás', async () => {
    const [buyer, raffle] = [await createUser(), await createRaffle()];
    const [late, soon, middle, extra] = [await give(buyer, 80), await give(buyer, 5), await give(buyer, 20), await give(buyer, 90)];
    const bought = await buy(buyer, raffle.id, 10, { amount: 14 });
    expect(bought).toMatchObject({ success: true, amount: 14 });
    const used = await uses(bought.transactionId!);
    expect(used.map((row) => [row.amount, row.status])).toEqual([[2, 'pending'], [2, 'pending'], [2, 'pending']]);
    expect(new Set(used.map((row) => row.code_id))).toEqual(new Set([soon.id, middle.id, late.id]));
    expect((await availableRewards(prisma, buyer.id)).map((reward) => reward.id)).toEqual([extra.id]);
    await approve(bought.transactionId!);
    expect((await uses(bought.transactionId!)).every((row) => row.status === 'confirmed')).toBe(true);
    expect(await findMoneyProblems()).toEqual([]);
  });

  it('dos compras a la vez no gastan el mismo descuento', async () => {
    for (let i = 0; i < 15; i += 1) {
      const buyer = await createUser();
      const raffles = [await createRaffle(), await createRaffle()];
      await give(buyer);
      actAs(buyer);
      const results = await Promise.all(raffles.map((raffle) => startRafflePurchaseAction(raffle.id, { paymentMethodId: methodId, tickets: 1 })));
      expect(results.map((result) => result.purchase?.amount).sort()).toEqual([1.8, 2]);
    }
    expect(await prisma.discount_redemptions.count()).toBe(15);
  });

  it('la persona puede guardarlos, y un total viejo no se registra', async () => {
    const [buyer, raffle] = [await createUser(), await createRaffle()];
    await give(buyer);
    expect((await buy(buyer, raffle.id, 1, { amount: 2 })).error).toMatch(/El total cambió/);
    const bought = await buy(buyer, raffle.id, 1, { amount: 2, useRewards: false });
    expect(bought).toMatchObject({ success: true, amount: 2 });
    expect(await availableRewards(prisma, buyer.id)).toHaveLength(1);
  });

  it('con un código promocional se usa solo lo que más descuenta', async () => {
    const [buyer, raffle] = [await createUser(), await createRaffle()];
    const [reward] = [await give(buyer), await give(buyer)];
    await prisma.discount_codes.createMany({ data: [{ code: 'QUINCE', discount_type: 'percent', value: 15, max_uses_per_user: 9 }, { code: 'MITAD', discount_type: 'percent', value: 50 }] });
    // 20 % ganado contra 15 %: el código no se gasta
    const first = await buy(buyer, raffle.id, 5, { discountCode: 'QUINCE' });
    expect(first.amount).toBe(8);
    expect(await prisma.discount_redemptions.count({ where: { discount_codes: { code: 'QUINCE' } } })).toBe(0);
    actAs(staff);
    await rejectManualPayment({ transactionId: first.transactionId!, rejectionReason: 'La referencia no existe en el banco', moneyReceived: false });
    // El tope es de los descuentos ganados: un código del administrador vale lo que dice
    const second = await buy(buyer, raffle.id, 5, { discountCode: 'MITAD' });
    expect(second.amount).toBe(5);
    expect(await availableRewards(prisma, buyer.id)).toHaveLength(2);
    // El propio no se escribe: se aplica solo
    expect((await buy(buyer, raffle.id, 1, { discountCode: reward.code })).error).toMatch(/se aplican solos/);
  });

  it('cambiar la compra o rechazar el pago devuelve los descuentos; los vencidos no se aplican', async () => {
    const [buyer, raffle] = [await createUser(), await createRaffle()];
    await give(buyer);
    await give(buyer);
    await give(buyer, -1);
    actAs(buyer);
    const started = await startRafflePurchaseAction(raffle.id, { paymentMethodId: methodId, tickets: 1 });
    expect(await availableRewards(prisma, buyer.id)).toHaveLength(0);
    await cancelPurchaseAction(started.purchase!.id);
    expect(await availableRewards(prisma, buyer.id)).toHaveLength(2);
  });
});

describe('un sorteo cancelado', () => {
  it('devuelve los descuentos con un plazo nuevo, también los de un pago en revisión, y conserva el premio de quien invitó', async () => {
    const [referrer, raffle] = [await createUser(), await createRaffle()];
    const [paid, waiting] = [await createUser('participant', { referredBy: referrer.id }), await createUser()];
    const used = [await give(paid, 2), await give(waiting, 2)];
    const [first, second] = [await buy(paid, raffle.id, 5), await buy(waiting, raffle.id, 5)];
    await approve(first.transactionId!);
    expect((await availableRewards(prisma, referrer.id)).length).toBe(1);

    await prisma.$transaction((tx) => cancelRaffle(tx, { raffleId: raffle.id, reason: 'No llegamos a la meta', actor: SYSTEM_ACTOR, now: new Date() }));
    await approve(second.transactionId!);
    for (const [index, person] of [paid, waiting].entries()) {
      const [reward] = await availableRewards(prisma, person.id);
      expect(reward.id).toBe(used[index].id);
      expect(new Date(reward.validUntil!).getTime()).toBeGreaterThan(Date.now() + 89 * DAY);
    }
    expect((await availableRewards(prisma, referrer.id)).length).toBe(1);
    expect(await findMoneyProblems()).toEqual([]);
  });
});

describe('Invita y gana', () => {
  const REGISTER = { fullName: 'Ana Pérez', idNumber: '1710034065', phoneNumber: '0991234567', cityId: null, parishId: null, address: 'Av. Amazonas', email: 'ana@test.local', password: 'Segura123', acceptTerms: true };
  const codeOf = async (person: Person) => (await prisma.profiles.findUniqueOrThrow({ where: { id: person.id } })).referral_code;

  it('la persona invitada tiene descuento solo en su primera compra', async () => {
    const referrer = await createUser();
    expect((await registerUser({ ...REGISTER, referralCode: await codeOf(referrer) })).success).toBe(true);
    const { id } = await prisma.users.findUniqueOrThrow({ where: { email: REGISTER.email } });
    const friend = { id, email: REGISTER.email, role: 'participant' };
    expect(await availableRewards(prisma, id)).toMatchObject([{ percent: 10, source: 'welcome' }]);

    const raffle = await createRaffle();
    const saved = await buy(friend, raffle.id, 5, { useRewards: false });
    await approve(saved.transactionId!);
    expect(await availableRewards(prisma, id)).toEqual([]);
    expect((await loadMyReferrals(id)).rewards).toMatchObject([{ state: 'voided' }]);
    expect((await loadMyReferrals(referrer.id))).toMatchObject({ invited: 1, bought: 1, month: 1, rewards: [{ state: 'available', percent: 10 }] });
  });

  it('sin programa, sin invitación o con el mismo teléfono no hay descuento de bienvenida', async () => {
    const referrer = await createUser();
    await prisma.profiles.update({ where: { id: referrer.id }, data: { phone_number: '+593 99 123 4567' } });
    await registerUser({ ...REGISTER, referralCode: await codeOf(referrer) });
    expect(await prisma.discount_codes.count()).toBe(0);
  });

  it('no premia pagos menores al mínimo ni cuentas de la misma persona', async () => {
    const [referrer, raffle] = [await createUser(), await createRaffle()];
    const small = await createUser('participant', { referredBy: referrer.id });
    await approve((await buy(small, raffle.id, 2)).transactionId!);
    const same = await createUser('participant', { referredBy: referrer.id });
    const { phone_number } = await prisma.profiles.findUniqueOrThrow({ where: { id: referrer.id } });
    await prisma.profiles.update({ where: { id: same.id }, data: { phone_number: `+593${phone_number.slice(1)}` } });
    await approve((await buy(same, raffle.id, 5)).transactionId!);
    expect(await prisma.referral_rewards.count()).toBe(0);
    expect(await prisma.audit_logs.count({ where: { action: 'referral.blocked' } })).toBe(1);
  });

  it('respeta el máximo del mes aunque se aprueben dos a la vez', async () => {
    await saveReferralSettings({ ...DEFAULT_REFERRAL_SETTINGS, monthlyLimit: 2 }, staff.id);
    const [referrer, raffles] = [await createUser(), [await createRaffle(), await createRaffle(), await createRaffle(), await createRaffle()]];
    const payments: string[] = [];
    for (const raffle of raffles) payments.push((await buy(await createUser('participant', { referredBy: referrer.id }), raffle.id, 5)).transactionId!);
    actAs(staff);
    const results = await Promise.all(payments.map((transactionId) => approveManualPayment({ transactionId })));
    expect(results.every((result) => result.success)).toBe(true);
    expect(await prisma.referral_rewards.count()).toBe(2);
  });

  it('si la compra se anula, el premio sin usar se anula; si la compra se aprueba bien después, vuelve', async () => {
    const [admin, referrer, raffle] = [await createUser('admin'), await createUser(), await createRaffle()];
    const friend = await createUser('participant', { referredBy: referrer.id });
    const id = (await buy(friend, raffle.id, 5)).transactionId!;
    await approve(id);
    const correct = async (input: { kind: 'void'; moneyReceived: boolean } | { kind: 'reopen' }) => {
      actAs(admin);
      const { updated_at } = await prisma.payment_transactions.findUniqueOrThrow({ where: { id } });
      const result = await correctPaymentAction({ transactionId: id, version: updated_at.toISOString(), reason: 'Lo aprobé por error, revisar', ...input });
      expect(result.success, result.error).toBe(true);
    };
    await correct({ kind: 'void', moneyReceived: false });
    expect(await availableRewards(prisma, referrer.id)).toEqual([]);
    expect((await loadMyReferrals(referrer.id))).toMatchObject({ month: 0, rewards: [{ state: 'voided' }] });

    await correct({ kind: 'reopen' });
    await approve(id);
    expect(await availableRewards(prisma, referrer.id)).toHaveLength(1);
    expect(await prisma.referral_rewards.count()).toBe(1);

    // Ya usado, no se toca
    const reused = await buy(referrer, raffle.id, 5);
    expect(reused.amount).toBe(9);
    await correct({ kind: 'void', moneyReceived: true });
    expect((await uses(reused.transactionId!))[0].status).toBe('pending');
    expect((await prisma.referral_rewards.findFirstOrThrow()).voided_at).toBeNull();
  });

  it('valida la configuración y completa la guardada antes de las opciones nuevas', async () => {
    const admin = await createUser('admin');
    await prisma.app_settings.create({ data: { key: 'referral_program', value: { enabled: true, percent: 15, validityDays: 60 } } });
    expect(await getReferralSettings()).toEqual({ ...DEFAULT_REFERRAL_SETTINGS, percent: 15, validityDays: 60 });
    actAs(admin);
    for (const wrong of [{ percent: 0 }, { percent: 51 }, { capPercent: 91 }, { capCents: 0 }, { friendPercent: -1 }, { monthlyLimit: 1.5 }, { minPaymentCents: NaN }]) {
      expect((await updateReferralSettings({ ...DEFAULT_REFERRAL_SETTINGS, ...wrong }, PASSWORD)).success, JSON.stringify(wrong)).toBe(false);
    }
    expect((await updateReferralSettings({ ...DEFAULT_REFERRAL_SETTINGS, capCents: 500 }, PASSWORD)).success).toBe(true);
    expect((await getReferralSettings()).capCents).toBe(500);
  });
});
