import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase, uniqueReference } from './helpers';
import { updatePlan, type PlanInput } from '../../src/lib/actions/admin';
import { createPlanManualPayment } from '../../src/lib/actions/subscriptions';
import { approveManualPayment } from '../../src/lib/payments/approve-manual-payment';
import { enrollActiveSubscribersInRaffle } from '../../src/lib/raffle/entries';
import { processSubscriptions } from '../../src/lib/subscriptions/lifecycle';

beforeEach(resetDatabase);

const DAY = 86_400_000;
const BASE: PlanInput = { name: 'Básico', description: null, price: 5, currency: 'USD', interval: 'month', benefits: ['Dos sorteos'], max_concurrent_raffles: 2, is_active: true };

async function setup() {
  const [admin, staff, buyer, method] = [await createUser('admin'), await createUser('staff'), await createUser(), await createPaymentMethod()];
  const plan = await prisma.plans.create({ data: { ...BASE, benefits: BASE.benefits! } });
  const request = async () => {
    actAs(buyer);
    expect((await createPlanManualPayment(plan.id, { paymentMethodId: method.id, reference: uniqueReference() })).success).toBe(true);
    return prisma.payment_transactions.findFirstOrThrow({ where: { status: 'pending' } });
  };
  const edit = async (changes: Partial<PlanInput>) => {
    actAs(admin);
    expect((await updatePlan(plan.id, { ...BASE, ...changes })).error).toBeNull();
  };
  const approve = async (transactionId: string) => {
    actAs(staff);
    expect((await approveManualPayment({ transactionId })).success).toBe(true);
    return prisma.subscriptions.findFirstOrThrow({ where: { user_id: buyer.id, status: 'active' } });
  };
  const enrolled = () => prisma.raffle_entries.count({ where: { user_id: buyer.id } });
  return { admin, staff, buyer, method, plan, request, edit, approve, enrolled };
}
const days = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / DAY);

describe('un plan editado no cambia los pagos ya enviados', () => {
  it('pagó un mes: recibe un mes y sus beneficios, aunque el plan pase a año', async () => {
    const context = await setup();
    for (let i = 0; i < 4; i += 1) await createRaffle();
    const payment = await context.request();
    await context.edit({ interval: 'year', price: 50, max_concurrent_raffles: 1, name: 'Anual' });
    const subscription = await context.approve(payment.id);
    expect(days(subscription.current_period_start!, subscription.current_period_end!)).toBeLessThanOrEqual(31);
    expect(await context.enrolled()).toBe(2);

    // Los sorteos que se publican después respetan lo comprado
    await prisma.raffles.updateMany({ data: { status: 'closed' } });
    const later = await Promise.all([createRaffle(), createRaffle(), createRaffle()]);
    for (const raffle of later) await enrollActiveSubscribersInRaffle(raffle.id);
    expect(await context.enrolled()).toBe(4);
    await prisma.raffles.updateMany({ data: { status: 'closed' } });
    await Promise.all([createRaffle(), createRaffle(), createRaffle()]);
    await processSubscriptions(new Date());
    expect(await context.enrolled()).toBe(6);
  });

  it('pagó un año: recibe un año aunque el plan pase a mes', async () => {
    const context = await setup();
    await context.edit({ interval: 'year' });
    const payment = await context.request();
    await context.edit({ interval: 'month' });
    const subscription = await context.approve(payment.id);
    expect(days(subscription.current_period_start!, subscription.current_period_end!)).toBeGreaterThanOrEqual(365);
  });

  it('al renovar con otras condiciones, las nuevas empiezan cuando termina el período ya pagado', async () => {
    const context = await setup();
    const first = await context.approve((await context.request()).id);
    await context.edit({ max_concurrent_raffles: 1 });
    await context.approve((await context.request()).id);
    await Promise.all([createRaffle(), createRaffle(), createRaffle()]);
    await processSubscriptions(new Date());
    expect(await context.enrolled()).toBe(2);

    const later = new Date(first.current_period_end!.getTime() + DAY);
    await prisma.raffles.updateMany({ data: { status: 'closed' } });
    for (let i = 0; i < 3; i += 1) await createRaffle({ end_date: new Date(later.getTime() + 7 * DAY), draw_date: new Date(later.getTime() + 8 * DAY) });
    await processSubscriptions(later);
    expect(await context.enrolled()).toBe(3);
  });

  it('un pago anterior, sin condiciones guardadas, usa el plan vigente', async () => {
    const context = await setup();
    const payment = await prisma.payment_transactions.create({
      data: { user_id: context.buyer.id, payment_method_id: context.method.id, transaction_type: 'subscription', amount: 5, metadata: { plan_id: context.plan.id, plan_interval: 'month' } },
    });
    await context.edit({ interval: 'year' });
    const subscription = await context.approve(payment.id);
    expect(days(subscription.current_period_start!, subscription.current_period_end!)).toBeGreaterThanOrEqual(365);
  });

  it('renovar el 31 de enero llega al último día de febrero, en hora de Ecuador', async () => {
    const context = await setup();
    const subscription = await prisma.subscriptions.create({
      data: { user_id: context.buyer.id, plan_id: context.plan.id, current_period_start: new Date(), current_period_end: new Date('2099-01-31T22:30:00-05:00') },
    });
    await context.approve((await context.request()).id);
    expect((await prisma.subscriptions.findUniqueOrThrow({ where: { id: subscription.id } })).current_period_end).toEqual(new Date('2099-02-28T22:30:00-05:00'));
  });
});
