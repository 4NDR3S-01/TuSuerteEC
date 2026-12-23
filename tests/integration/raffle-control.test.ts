import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase, uniqueReference } from './helpers';
import { createManualTransferPayment } from '../../src/app/(app)/app/sorteos/[id]/actions';
import { cancelRaffleAction, pauseRaffle, resumeRaffle } from '../../src/lib/actions/raffle-control';
import { getOpsAlerts } from '../../src/lib/actions/ops';
import { getPublicRaffle, listPublicRaffles } from '../../src/lib/queries/public';
import { createRaffleEntries } from '../../src/lib/raffle/entries';
import { advanceRaffle } from '../../src/lib/raffle/lifecycle';

beforeEach(resetDatabase);

const REASON = 'El proveedor no entregó el premio.';
const load = (id: string) => prisma.raffles.findUniqueOrThrow({ where: { id } });
const sell = async (raffleId: string, count: number, entrySource: 'manual_purchase' | 'subscription' = 'manual_purchase') => {
  const user = await createUser();
  await prisma.$transaction((tx) => createRaffleEntries(tx, { raffleId, userId: user.id, entrySource, count }));
};

describe('cancelar', () => {
  it('cancelar exige motivo de 10 a 300 caracteres y el título exacto', async () => {
    actAs(await createUser('admin'));
    const raffle = await createRaffle({ title: 'Moto 2026' });
    for (const input of [
      { reason: 'corto', confirmTitle: 'Moto 2026' },
      { reason: 'x'.repeat(301), confirmTitle: 'Moto 2026' },
      { reason: REASON, confirmTitle: 'moto 2026' },
      { reason: REASON, confirmTitle: '' },
    ]) {
      expect((await cancelRaffleAction(raffle.id, input)).success).toBe(false);
    }
    expect((await load(raffle.id)).status).toBe('active');
    expect((await cancelRaffleAction(raffle.id, { reason: REASON, confirmTitle: ' Moto 2026 ' })).success).toBe(true);
    expect(await load(raffle.id)).toMatchObject({ status: 'canceled', cancel_reason: REASON });
  });

  it('no se cancela un sorteo ya sorteado', async () => {
    actAs(await createUser('admin'));
    for (const status of ['draft', 'drawn', 'completed', 'canceled']) {
      const raffle = await createRaffle({ status });
      expect((await cancelRaffleAction(raffle.id, { reason: REASON, confirmTitle: raffle.title })).success).toBe(false);
      expect((await load(raffle.id)).status).toBe(status);
    }
  });
});

describe('pausar', () => {
  it('detiene el avance y las compras hasta reanudar', async () => {
    const admin = await createUser('admin');
    const buyer = await createUser();
    const method = await createPaymentMethod();
    const raffle = await createRaffle({ min_tickets: 1 });
    await sell(raffle.id, 1);
    actAs(admin);
    expect((await pauseRaffle(raffle.id, 'no')).success).toBe(false);
    expect((await pauseRaffle(raffle.id, 'Revisamos un reclamo')).success).toBe(true);
    expect((await pauseRaffle(raffle.id, 'Revisamos un reclamo')).success).toBe(false);

    const later = new Date(raffle.end_date!.getTime() + 1000);
    expect(await advanceRaffle(raffle.id, later)).toBe('none');
    const buy = () => createManualTransferPayment(raffle.id, { paymentMethodId: method.id, reference: uniqueReference(), tickets: 1 });
    actAs(buyer);
    expect((await buy()).error).toMatch(/pausa/);

    actAs(admin);
    expect((await resumeRaffle(raffle.id)).success).toBe(true);
    expect((await resumeRaffle(raffle.id)).success).toBe(false);
    expect(await load(raffle.id)).toMatchObject({ automation_paused_at: null, pause_reason: null });
    actAs(buyer);
    expect((await buy()).success).toBe(true);
    expect(await advanceRaffle(raffle.id, later)).toBe('verifying');
    expect(await prisma.audit_logs.count({ where: { action: { in: ['raffle.pause', 'raffle.resume'] }, actor_id: admin.id } })).toBe(2);
  });

  it('staff no cancela ni pausa', async () => {
    const raffle = await createRaffle();
    for (const user of [await createUser('staff'), await createUser(), null]) {
      actAs(user);
      expect((await cancelRaffleAction(raffle.id, { reason: REASON, confirmTitle: raffle.title })).success).toBe(false);
      expect((await pauseRaffle(raffle.id, 'Revisamos un reclamo')).success).toBe(false);
      expect((await resumeRaffle(raffle.id)).success).toBe(false);
    }
    expect(await load(raffle.id)).toMatchObject({ status: 'active', automation_paused_at: null });
  });
});

describe('lo que ve el público', () => {
  it('las consultas públicas no incluyen prize_cost, extra_costs, min_tickets ni pause_reason, y entries_count es null mientras se vende', async () => {
    const raffle = await createRaffle({ min_tickets: 4, prize_cost: 987, extra_costs: 654, pause_reason: 'secreto interno' });
    await sell(raffle.id, 3);
    await sell(raffle.id, 5, 'subscription');
    for (const status of ['active', 'verifying', 'canceled', 'closed', 'drawn']) {
      await prisma.raffles.update({ where: { id: raffle.id }, data: { status } });
      const detail = await getPublicRaffle(raffle.id);
      const selling = ['active', 'verifying'].includes(status);
      expect(detail).toMatchObject({ goal_percent: selling ? 75 : null, entries_count: ['closed', 'drawn'].includes(status) ? 8 : null });
      for (const hidden of ['prize_cost', 'extra_costs', 'min_tickets', 'pause_reason', '_count']) expect(detail).not.toHaveProperty(hidden);
      expect(JSON.stringify(detail)).not.toMatch(/987|654|secreto/);
    }
    await prisma.raffles.update({ where: { id: raffle.id }, data: { status: 'active' } });
    const [listed] = await listPublicRaffles();
    expect(listed).toMatchObject({ goal_percent: 75, entries_count: null });
    expect(listed).not.toHaveProperty('min_tickets');
  });
});

describe('alertas del equipo', () => {
  it('avisa de pagos fuera de plazo, sorteos sin ejecutar y pausas, pero no antes de tiempo', async () => {
    const admin = await createUser('admin');
    const buyer = await createUser();
    const method = await createPaymentMethod();
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    const waiting = await createRaffle({ status: 'verifying', end_date: ago(60), review_hours: 24 });
    await prisma.payment_transactions.create({ data: { user_id: buyer.id, payment_method_id: method.id, transaction_type: 'raffle_ticket', amount: 2, raffle_id: waiting.id } });
    const closed = await createRaffle({ status: 'closed', draw_date: ago(5) });
    actAs(admin);
    const ids = async () => (await getOpsAlerts('/administrador')).map((alert) => alert.id).filter((id) => ['review-late', 'draw-late', 'paused'].includes(id));
    expect(await ids()).toEqual([]);
    await prisma.raffles.update({ where: { id: waiting.id }, data: { end_date: ago(25 * 60) } });
    await prisma.raffles.update({ where: { id: closed.id }, data: { draw_date: ago(11) } });
    expect(await ids()).toEqual(['review-late', 'draw-late']);
    await pauseRaffle(closed.id, 'Revisamos un reclamo');
    expect(await ids()).toEqual(['review-late', 'paused']);
  });
});
