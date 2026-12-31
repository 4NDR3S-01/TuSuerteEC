import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase, uniqueReference } from './helpers';
import { createManualTransferPayment } from '../../src/app/(app)/app/sorteos/[id]/actions';
import { createPlanManualPayment } from '../../src/lib/actions/subscriptions';
import { processFavoriteReminders } from '../../src/lib/marketing/favorites';
import { approveManualPayment, rejectManualPayment } from '../../src/lib/payments/approve-manual-payment';
import { enrollActiveSubscribersInRaffle } from '../../src/lib/raffle/entries';
import { remindMissingAccounts } from '../../src/lib/refunds/service';
import { processSubscriptions } from '../../src/lib/subscriptions/lifecycle';

beforeEach(resetDatabase);

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = new Date();
const at = (ms: number) => new Date(NOW.getTime() + ms);

const createPlan = (max: number | null = null) => prisma.plans.create({ data: { name: 'Básico', price: 5, interval: 'month', max_concurrent_raffles: max } });

async function subscribe({ end = at(30 * DAY), max = null as number | null } = {}) {
  const user = await createUser();
  const plan = await createPlan(max);
  const subscription = await prisma.subscriptions.create({
    data: { user_id: user.id, plan_id: plan.id, status: 'active', current_period_start: at(-30 * DAY), current_period_end: end },
  });
  return { user, plan, subscription };
}

const titles = async (userId: string) =>
  (await prisma.notifications.findMany({ where: { user_id: userId }, orderBy: { created_at: 'asc' } })).map((row) => row.title);

describe('vencimiento de planes', () => {
  it('avisa a 7 y 1 días y al vencer, una vez cada uno', async () => {
    const { user } = await subscribe();
    const count = async (ms: number) => {
      await processSubscriptions(at(ms));
      await processSubscriptions(at(ms + 60_000));
      return (await titles(user.id)).length;
    };
    expect(await count(22 * DAY)).toBe(0);
    expect(await count(23 * DAY)).toBe(1);
    expect(await count(28 * DAY)).toBe(1);
    expect(await count(29 * DAY)).toBe(2);
    expect(await count(30 * DAY)).toBe(3);
    expect(await count(40 * DAY)).toBe(3);
    expect(await prisma.email_outbox.count({ where: { user_id: user.id } })).toBe(3);
  });

  it('tras 30 días apagado solo avisa del vencimiento', async () => {
    const { user } = await subscribe({ end: at(5 * DAY) });
    await processSubscriptions(at(35 * DAY));
    expect(await titles(user.id)).toEqual(['Tu plan terminó']);
  });

  it('no avisa de planes que vencieron hace meses, pero los marca', async () => {
    const { user, subscription } = await subscribe({ end: at(-90 * DAY) });
    await processSubscriptions(NOW);
    expect(await titles(user.id)).toEqual([]);
    expect((await prisma.subscriptions.findUniqueOrThrow({ where: { id: subscription.id } })).status).toBe('expired');
  });

  it('renovar reinicia los avisos', async () => {
    const { user, plan } = await subscribe({ end: at(5 * DAY) });
    await processSubscriptions(NOW);
    expect(await titles(user.id)).toHaveLength(1);
    const method = await createPaymentMethod();
    actAs(user);
    await createPlanManualPayment(plan.id, { paymentMethodId: method.id, reference: uniqueReference() });
    actAs(await createUser('staff'));
    const payment = await prisma.payment_transactions.findFirstOrThrow();
    expect((await approveManualPayment({ transactionId: payment.id })).success).toBe(true);
    const renewed = await prisma.subscriptions.findFirstOrThrow();
    await prisma.notifications.deleteMany({ where: { title: { startsWith: 'Pago' } } });
    const before = (await titles(user.id)).length;
    await processSubscriptions(new Date(renewed.current_period_end!.getTime() - 5 * DAY));
    expect(await titles(user.id)).toHaveLength(before + 1);
  });

  it('con una renovación en revisión no pide renovar otra vez', async () => {
    const { user, plan } = await subscribe({ end: at(5 * DAY) });
    const method = await createPaymentMethod();
    actAs(user);
    await createPlanManualPayment(plan.id, { paymentMethodId: method.id, reference: uniqueReference() });
    await processSubscriptions(NOW);
    expect(await titles(user.id)).toEqual(['Pago recibido']);
  });

  it('marca expired y conserva participaciones', async () => {
    const { user, subscription } = await subscribe({ end: at(DAY) });
    const raffle = await createRaffle({ entry_mode: 'hybrid' });
    await processSubscriptions(NOW);
    expect(await prisma.raffle_entries.count({ where: { raffle_id: raffle.id, user_id: user.id } })).toBe(1);
    await processSubscriptions(at(DAY));
    expect((await prisma.subscriptions.findUniqueOrThrow({ where: { id: subscription.id } })).status).toBe('expired');
    expect(await prisma.raffle_entries.count({ where: { raffle_id: raffle.id, user_id: user.id } })).toBe(1);
  });
});

describe('inscripción automática', () => {
  it('al liberarse un cupo inscribe en el siguiente sorteo', async () => {
    const { user } = await subscribe({ max: 1 });
    const first = await createRaffle({ entry_mode: 'hybrid', draw_date: at(8 * DAY) });
    const second = await createRaffle({ entry_mode: 'subscribers_only', draw_date: at(9 * DAY) });
    const entered = async () => (await prisma.raffle_entries.findMany({ where: { user_id: user.id }, orderBy: { created_at: 'asc' } })).map((row) => row.raffle_id);
    await processSubscriptions(NOW);
    await processSubscriptions(NOW);
    expect(await entered()).toEqual([first.id]);
    await prisma.raffles.update({ where: { id: first.id }, data: { status: 'closed' } });
    await processSubscriptions(NOW);
    expect(await entered()).toEqual([first.id, second.id]);
  });

  it('no inscribe en sorteos en pausa, terminados, solo de boletos ni a cuentas suspendidas', async () => {
    const { user } = await subscribe();
    const suspended = await subscribe();
    await prisma.users.update({ where: { id: suspended.user.id }, data: { suspended_at: NOW } });
    await createRaffle({ entry_mode: 'tickets_only' });
    await createRaffle({ automation_paused_at: NOW });
    await createRaffle({ end_date: at(-HOUR) });
    await processSubscriptions(NOW);
    expect(await prisma.raffle_entries.count({ where: { user_id: user.id } })).toBe(0);
    await createRaffle();
    await processSubscriptions(NOW);
    expect(await prisma.raffle_entries.findMany({ select: { user_id: true } })).toEqual([{ user_id: user.id }]);
  });
});

describe('cambio de plan', () => {
  const buy = async (user: { id: string; role: string }, planId: string) => {
    const method = (await prisma.payment_methods.findFirst()) ?? (await createPaymentMethod());
    actAs(user);
    expect((await createPlanManualPayment(planId, { paymentMethodId: method.id, reference: uniqueReference() })).error).toBeUndefined();
    const { id } = await prisma.payment_transactions.findFirstOrThrow({ where: { status: 'pending' } });
    actAs(await createUser('staff'));
    return approveManualPayment({ transactionId: id });
  };
  const chain = async (userId: string) => (await prisma.subscriptions.findMany({ where: { user_id: userId }, orderBy: { current_period_end: 'asc' } }));

  it('el nuevo empieza cuando termina el actual y nadie pierde días', async () => {
    const { user, plan } = await subscribe({ end: at(10 * DAY) });
    const other = await createPlan(3);
    expect((await buy(user, other.id)).message).toMatch(/empieza el/);
    const [current, next] = await chain(user.id);
    expect(current).toMatchObject({ plan_id: plan.id, status: 'active', current_period_end: at(10 * DAY) });
    expect(next).toMatchObject({ plan_id: other.id, status: 'scheduled', current_period_start: at(10 * DAY) });

    // Renovar el plan nuevo lo alarga; volver al primero va al final de la fila
    await buy(user, other.id);
    await buy(user, plan.id);
    const rows = await chain(user.id);
    expect(rows.map((row) => row.status)).toEqual(['active', 'scheduled', 'scheduled']);
    expect(rows[2].current_period_start).toEqual(rows[1].current_period_end);
    expect(await prisma.subscription_periods.count()).toBe(3);
  });

  it('al terminar el actual empieza el siguiente, con un solo aviso y sus propios límites', async () => {
    const { user } = await subscribe({ end: at(5 * DAY), max: 1 });
    await buy(user, (await createPlan(2)).id);
    await prisma.notifications.deleteMany();
    for (const draw of [20, 21, 22]) await createRaffle({ draw_date: at(draw * DAY), end_date: at((draw - 1) * DAY) });
    const entries = () => prisma.raffle_entries.count({ where: { user_id: user.id } });
    await processSubscriptions(at(4 * DAY));
    expect([await titles(user.id), await entries()]).toEqual([[], 1]);
    await processSubscriptions(at(5 * DAY));
    await processSubscriptions(at(5 * DAY + 60_000));
    expect([await titles(user.id), await entries()]).toEqual([['Empezó tu nuevo plan'], 2]);
    expect((await chain(user.id)).map((row) => row.status)).toEqual(['expired', 'active']);
  });

  it('un plan programado vale desde su fecha aunque el proceso automático no haya corrido', async () => {
    const { user, subscription } = await subscribe({ end: at(-HOUR) });
    await prisma.subscriptions.update({ where: { id: subscription.id }, data: { status: 'scheduled', current_period_start: at(-DAY), current_period_end: at(DAY) } });
    const raffle = await createRaffle();
    await enrollActiveSubscribersInRaffle(raffle.id);
    expect(await prisma.raffle_entries.count({ where: { user_id: user.id } })).toBe(1);
  });
});

describe('avisos', () => {
  it('recuerda favoritos sin que el usuario abra la app', async () => {
    const user = await createUser();
    const soon = await createRaffle({ end_date: at(20 * HOUR) });
    const later = await createRaffle();
    await prisma.raffle_favorites.createMany({ data: [soon, later].map((raffle) => ({ user_id: user.id, raffle_id: raffle.id })) });
    await processFavoriteReminders(NOW);
    await processFavoriteReminders(NOW);
    const notices = await prisma.notifications.findMany({ where: { user_id: user.id } });
    expect(notices.map((row) => row.action_url)).toEqual([`/app/sorteos/${soon.id}`]);
    expect(await prisma.email_outbox.count({ where: { user_id: user.id } })).toBe(1);
  });

  it('un sorteo postergado vuelve a recordarse antes de su nuevo cierre', async () => {
    const user = await createUser();
    const raffle = await createRaffle({ end_date: at(20 * HOUR) });
    await prisma.raffle_favorites.create({ data: { user_id: user.id, raffle_id: raffle.id } });
    await processFavoriteReminders(NOW);
    await prisma.raffles.update({ where: { id: raffle.id }, data: { end_date: at(7 * DAY) } });
    await processFavoriteReminders(at(6.5 * DAY));
    expect(await titles(user.id)).toHaveLength(2);
  });

  it('avisa y envía correo al recibir, aprobar y rechazar un pago', async () => {
    const user = await createUser();
    const staff = await createUser('staff');
    const method = await createPaymentMethod();
    const raffle = await createRaffle();
    for (const review of ['approve', 'reject']) {
      actAs(user);
      expect((await createManualTransferPayment(raffle.id, { paymentMethodId: method.id, reference: uniqueReference(), tickets: 1 })).success).toBe(true);
      const { id } = await prisma.payment_transactions.findFirstOrThrow({ where: { status: 'pending' } });
      actAs(staff);
      const result = review === 'approve'
        ? await approveManualPayment({ transactionId: id })
        : await rejectManualPayment({ transactionId: id, rejectionReason: 'No aparece en el banco', moneyReceived: false });
      expect(result.success).toBe(true);
    }
    expect(await titles(user.id)).toEqual(['Pago recibido', 'Pago aprobado', 'Pago recibido', 'Pago no verificado']);
    expect(await prisma.email_outbox.count({ where: { user_id: user.id } })).toBe(4);
  });
});

/** Hace fallar en la base los avisos de una persona, como un dato dañado */
async function breakNoticesFor(userId: string) {
  await prisma.$executeRawUnsafe(`ALTER TABLE notifications ADD CONSTRAINT aviso_roto CHECK (user_id <> '${userId}') NOT VALID`);
  return () => prisma.$executeRawUnsafe('ALTER TABLE notifications DROP CONSTRAINT aviso_roto');
}

describe('un fallo no detiene a los demás', () => {
  it('planes: avisa al resto, inscribe y al final informa el error', async () => {
    const broken = await subscribe({ end: at(-HOUR) });
    const healthy = await subscribe({ end: at(-HOUR / 2) });
    const active = await subscribe();
    const raffle = await createRaffle({ entry_mode: 'hybrid' });
    const repair = await breakNoticesFor(broken.user.id);
    try {
      await expect(processSubscriptions(NOW)).rejects.toThrow(broken.subscription.id);
    } finally {
      await repair();
    }
    expect(await titles(healthy.user.id)).toEqual(['Tu plan terminó']);
    expect(await prisma.raffle_entries.count({ where: { raffle_id: raffle.id, user_id: active.user.id } })).toBe(1);
    await processSubscriptions(NOW);
    expect(await titles(broken.user.id)).toEqual(['Tu plan terminó']);
  });

  it('devoluciones: el recordatorio llega a los demás', async () => {
    const [broken, healthy] = [await createUser(), await createUser()];
    const method = await createPaymentMethod();
    for (const user of [broken, healthy]) {
      const payment = await prisma.payment_transactions.create({ data: { user_id: user.id, payment_method_id: method.id, transaction_type: 'raffle_ticket', amount: 4 } });
      await prisma.refunds.create({ data: { transaction_id: payment.id, user_id: user.id, amount: 4, reason: 'x', created_at: at(-4 * DAY) } });
    }
    const repair = await breakNoticesFor(broken.id);
    try {
      await expect(remindMissingAccounts(NOW)).rejects.toThrow();
    } finally {
      await repair();
    }
    expect(await titles(healthy.id)).toHaveLength(1);
  });

  it('favoritos: un sorteo que falla no impide avisar del otro', async () => {
    const [broken, healthy] = [await createUser(), await createUser()];
    for (const user of [broken, healthy]) {
      const raffle = await createRaffle({ end_date: at(2 * HOUR) });
      await prisma.raffle_favorites.create({ data: { user_id: user.id, raffle_id: raffle.id } });
    }
    const repair = await breakNoticesFor(broken.id);
    try {
      await expect(processFavoriteReminders(NOW)).rejects.toThrow();
    } finally {
      await repair();
    }
    expect(await titles(healthy.id)).toEqual(['Un sorteo que guardaste está por cerrar']);
  });
});

describe('cupo por persona con pagos en revisión', () => {
  it('los boletos de un pago pendiente ocupan el máximo: no se inscribe por plan', async () => {
    const { user } = await subscribe();
    const method = await createPaymentMethod();
    const raffle = await createRaffle({ entry_mode: 'hybrid', max_entries_per_user: 5 });
    const payment = await prisma.payment_transactions.create({
      data: { user_id: user.id, payment_method_id: method.id, transaction_type: 'raffle_ticket', amount: 10, raffle_id: raffle.id, metadata: { tickets_requested: 5 } },
    });
    const entries = () => prisma.raffle_entries.count({ where: { raffle_id: raffle.id, user_id: user.id } });
    await processSubscriptions(NOW);
    await enrollActiveSubscribersInRaffle(raffle.id);
    expect(await entries()).toBe(0);
    await prisma.payment_transactions.update({ where: { id: payment.id }, data: { status: 'rejected' } });
    await processSubscriptions(NOW);
    expect(await entries()).toBe(1);
  });
});
