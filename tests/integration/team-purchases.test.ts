import { beforeEach, expect, it } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase, uniqueReference } from './helpers';
import { createManualTransferPayment } from '../../src/app/(app)/app/sorteos/[id]/actions';
import { createPlanManualPayment } from '../../src/lib/actions/subscriptions';
import { approveManualPayment } from '../../src/lib/payments/approve-manual-payment';
import { enrollActiveSubscribersInRaffle, enrollPendingSubscribers, enrollSubscriptionInActiveRaffles } from '../../src/lib/raffle/entries';

beforeEach(resetDatabase);

const plan = () => prisma.plans.create({ data: { name: 'Plan', price: 10 } });
const proof = (paymentMethodId: string) => ({ paymentMethodId, reference: uniqueReference() });

it('nadie del equipo compra boletos ni planes', async () => {
  const [method, raffle, { id: planId }] = [await createPaymentMethod(), await createRaffle(), await plan()];
  for (const role of ['staff', 'admin'] as const) {
    actAs(await createUser(role));
    expect((await createManualTransferPayment(raffle.id, { ...proof(method.id), tickets: 1 })).error).toMatch(/equipo/);
    expect((await createPlanManualPayment(planId, proof(method.id))).error).toMatch(/equipo/);
  }
  expect(await prisma.payment_transactions.count()).toBe(0);
});

it('el plan de alguien del equipo no lo inscribe en sorteos nuevos, por ninguna vía', async () => {
  const [member, { id: plan_id }, raffle] = [await createUser('staff'), await plan(), await createRaffle()];
  const subscription = await prisma.subscriptions.create({ data: { user_id: member.id, plan_id, current_period_start: new Date(), current_period_end: new Date(Date.now() + 86_400_000) } });
  await enrollSubscriptionInActiveRaffles(subscription.id);
  await enrollActiveSubscribersInRaffle(raffle.id);
  await enrollPendingSubscribers(new Date());
  expect(await prisma.raffle_entries.count()).toBe(0);
  // Si vuelve a ser participante, su plan sirve otra vez
  await prisma.profiles.update({ where: { id: member.id }, data: { role: 'participant' } });
  await enrollPendingSubscribers(new Date());
  expect(await prisma.raffle_entries.count()).toBe(1);
});

it('lo pagado antes de entrar al equipo se respeta: boletos sí; un plan sin uso se devuelve', async () => {
  const [buyer, reviewer, method, raffle, { id: planId }] = [await createUser(), await createUser('staff'), await createPaymentMethod(), await createRaffle(), await plan()];
  actAs(buyer);
  const tickets = await createManualTransferPayment(raffle.id, { ...proof(method.id), tickets: 2 });
  expect((await createPlanManualPayment(planId, proof(method.id))).success).toBe(true);
  await prisma.profiles.update({ where: { id: buyer.id }, data: { role: 'staff' } });
  actAs(reviewer);
  expect((await approveManualPayment({ transactionId: tickets.transactionId! })).success).toBe(true);
  expect(await prisma.raffle_entries.count({ where: { user_id: buyer.id } })).toBe(2);
  const pending = await prisma.payment_transactions.findFirstOrThrow({ where: { transaction_type: 'subscription' } });
  expect((await approveManualPayment({ transactionId: pending.id })).error).toMatch(/equipo/);
  expect(await prisma.subscriptions.count()).toBe(0);
});
