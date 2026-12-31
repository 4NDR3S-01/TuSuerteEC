import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase, uniqueReference } from './helpers';
import { buyTickets } from './purchases';
import { loadMyReferrals } from '../../src/lib/queries/referrals';
import { approveManualPayment } from '../../src/lib/payments/approve-manual-payment';
import { DEFAULT_REFERRAL_SETTINGS, saveReferralSettings } from '../../src/lib/settings';
import { runTick } from '../../src/worker/tick';

beforeEach(resetDatabase);

type Person = Awaited<ReturnType<typeof createUser>>;
let methodId: string;
beforeEach(async () => {
  methodId = (await createPaymentMethod()).id;
  // Aquí se prueba la entrega: el pago mínimo y el máximo del mes van en stacked-discounts
  await saveReferralSettings({ ...DEFAULT_REFERRAL_SETTINGS, minPaymentCents: 0, monthlyLimit: 100 }, null as unknown as string);
});

async function pay(buyer: Person, raffleId: string) {
  actAs(buyer);
  const result = await buyTickets(raffleId, { paymentMethodId: methodId, reference: uniqueReference(), tickets: 1 });
  if (!result.success) throw new Error(result.error);
  return result.transactionId as string;
}

describe('recompensa por referido', () => {
  it('dos primeros pagos aprobados a la vez dan exactamente una recompensa (60 intentos)', async () => {
    const [referrer, one, two] = [await createUser(), await createUser('staff'), await createUser('staff')];
    const raffles = [await createRaffle(), await createRaffle()];
    for (let i = 0; i < 60; i += 1) {
      const buyer = await createUser('participant', { referredBy: referrer.id });
      const payments = [await pay(buyer, raffles[0].id), await pay(buyer, raffles[1].id)];
      actAs(one);
      const first = approveManualPayment({ transactionId: payments[0] });
      actAs(two);
      const second = approveManualPayment({ transactionId: payments[1] });
      expect((await Promise.all([first, second])).every((result) => result.success)).toBe(true);
      const rewards = await prisma.referral_rewards.findMany({ where: { referred_user_id: buyer.id }, include: { discount_codes: true } });
      expect(rewards, `intento ${i}`).toHaveLength(1);
      expect(rewards[0].discount_codes).toMatchObject({ owner_user_id: referrer.id, value: 10 });
    }
    expect(await prisma.discount_codes.count()).toBe(60);
  });

  it('si la entrega falla, el pago queda aprobado y el proceso automático la entrega después, una sola vez', async () => {
    const [referrer, staff, raffle] = [await createUser(), await createUser('staff'), await createRaffle()];
    const buyer = await createUser('participant', { referredBy: referrer.id });
    const transactionId = await pay(buyer, raffle.id);
    await prisma.$executeRawUnsafe(`ALTER TABLE discount_codes ADD CONSTRAINT codigo_roto CHECK (source <> 'referral') NOT VALID`);
    try {
      actAs(staff);
      expect((await approveManualPayment({ transactionId })).success).toBe(true);
      expect(await prisma.discount_codes.count()).toBe(0);
      actAs(referrer);
      expect((await loadMyReferrals(referrer.id)).rewards).toEqual([]);
      // El fallo queda a la vista en el estado del proceso
      expect(Object.keys((await runTick(new Date())).errors)).toEqual(['referidos']);
    } finally {
      await prisma.$executeRawUnsafe('ALTER TABLE discount_codes DROP CONSTRAINT codigo_roto');
    }
    // Lo prometido no cambia aunque el programa cambie antes de entregarla
    await saveReferralSettings({ ...DEFAULT_REFERRAL_SETTINGS, minPaymentCents: 0, enabled: false, percent: 50, validityDays: 5 }, staff.id);
    await Promise.all([runTick(new Date()), runTick(new Date())]);
    await runTick(new Date());
    const codes = await prisma.discount_codes.findMany();
    expect(codes).toMatchObject([{ owner_user_id: referrer.id, value: 10, source: 'referral' }]);
    expect(await prisma.notifications.count({ where: { user_id: referrer.id } })).toBe(1);
    expect((await loadMyReferrals(referrer.id)).rewards).toMatchObject([{ id: codes[0].id, percent: 10, state: 'available' }]);
  });

  it('con el programa apagado el primer pago no premia, y el segundo tampoco', async () => {
    const [referrer, staff, raffle] = [await createUser(), await createUser('staff'), await createRaffle()];
    const buyer = await createUser('participant', { referredBy: referrer.id });
    await saveReferralSettings({ ...DEFAULT_REFERRAL_SETTINGS, minPaymentCents: 0, enabled: false, percent: 10, validityDays: 90 }, staff.id);
    for (const enabled of [false, true]) {
      await saveReferralSettings({ ...DEFAULT_REFERRAL_SETTINGS, minPaymentCents: 0, enabled, percent: 10, validityDays: 90 }, staff.id);
      const transactionId = await pay(buyer, raffle.id);
      actAs(staff);
      expect((await approveManualPayment({ transactionId })).success).toBe(true);
    }
    expect(await prisma.referral_rewards.count()).toBe(0);
  });
});
