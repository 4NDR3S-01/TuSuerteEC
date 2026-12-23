import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createPaymentMethod, createRaffle, createUser, prisma, resetDatabase } from './helpers';
import { loadRaffleHeader, loadRaffleHistory, loadRaffleList, loadRaffleSummary, loadRaffleTickets } from '../../src/lib/queries/raffle-detail';

beforeEach(resetDatabase);
const now = new Date();

async function pay(raffleId: string, userId: string, extra: object = {}) {
  const method = await createPaymentMethod();
  return prisma.payment_transactions.create({ data: { user_id: userId, payment_method_id: method.id, transaction_type: 'raffle_ticket', amount: 20, raffle_id: raffleId, status: 'approved', ...extra } });
}
const ticket = (raffle_id: string, user_id: string, ticket_number: string, entry_source = 'manual_purchase') => prisma.raffle_entries.create({ data: { raffle_id, user_id, ticket_number, entry_source } });

describe('cabecera de la ficha', () => {
  it('solo la abre el equipo, con un sorteo que existe', async () => {
    const [raffle, draft] = [await createRaffle(), await createRaffle({ status: 'draft' })];
    expect(await loadRaffleHeader(raffle.id, 'participant', now)).toBeNull();
    expect(await loadRaffleHeader(raffle.id, '', now)).toBeNull();
    expect(await loadRaffleHeader('no-es-un-id', 'admin', now)).toBeNull();
    expect(await loadRaffleHeader(randomUUID(), 'admin', now)).toBeNull();
    expect(await loadRaffleHeader(draft.id, 'staff', now)).toBeNull();
    expect((await loadRaffleHeader(raffle.id, 'staff', now))!.title).toBe(raffle.title);
    expect(await loadRaffleSummary(raffle.id, 'participant')).toBeNull();
  });

  it('muestra a cada rol sus pestañas; devoluciones solo si existen', async () => {
    const [raffle, buyer] = [await createRaffle({ status: 'canceled' }), await createUser()];
    const tabs = async (role: string) => (await loadRaffleHeader(raffle.id, role, now))!.tabs.map((tab) => tab.key);
    expect(await tabs('admin')).toEqual(['resumen', 'pagos', 'boletos', 'ganadores', 'historial']);
    const payment = await pay(raffle.id, buyer.id);
    await prisma.refunds.create({ data: { transaction_id: payment.id, user_id: buyer.id, raffle_id: raffle.id, amount: 20, reason: 'x' } });
    expect(await tabs('admin')).toEqual(['resumen', 'pagos', 'boletos', 'ganadores', 'devoluciones', 'historial']);
    expect(await tabs('staff')).toEqual(['resumen', 'pagos', 'boletos', 'ganadores']);
  });

  it('ofrece solo las acciones posibles en cada estado', async () => {
    const buyer = await createUser();
    const actions = async (data: object, role = 'admin') => (await loadRaffleHeader((await createRaffle(data)).id, role, now))!.actions;
    expect(await actions({ status: 'draft' })).toEqual(['edit', 'publish', 'duplicate', 'delete']);
    expect(await actions({ status: 'active' })).toEqual(['edit', 'duplicate', 'pause', 'draft', 'cancel']);
    expect(await actions({ status: 'verifying' })).toEqual(['edit', 'duplicate', 'pause', 'cancel']);
    expect(await actions({ status: 'closed', automation_paused_at: now })).toEqual(['edit', 'duplicate', 'resume', 'cancel']);
    expect(await actions({ status: 'drawn' })).toEqual(['edit', 'duplicate', 'pause']);
    expect(await actions({ status: 'completed' })).toEqual(['edit', 'duplicate']);
    expect(await actions({ status: 'canceled', automation_paused_at: now })).toEqual(['duplicate']);
    expect(await actions({ status: 'active' }, 'staff')).toEqual([]);
    const sold = await createRaffle();
    await pay(sold.id, buyer.id, { status: 'pending' });
    expect((await loadRaffleHeader(sold.id, 'admin', now))!.actions).toEqual(['edit', 'duplicate', 'pause', 'cancel']);
  });
});

describe('resumen', () => {
  it('al administrador le da el dinero; al staff nunca se lo envía', async () => {
    const [raffle, buyer] = [await createRaffle({ min_tickets: 40, prize_cost: 30, extra_costs: 5, draw_seed: 'SEMILLA' }), await createUser()];
    for (let i = 1; i <= 10; i += 1) await ticket(raffle.id, buyer.id, `00${i}`);
    await ticket(raffle.id, buyer.id, '999', 'subscription');
    await pay(raffle.id, buyer.id, { amount: 20 });
    await pay(raffle.id, buyer.id, { amount: 8, status: 'pending' });
    const returned = await pay(raffle.id, buyer.id, { amount: 6, status: 'rejected', money_received: true });
    await prisma.refunds.create({ data: { transaction_id: returned.id, user_id: buyer.id, raffle_id: raffle.id, amount: 6, reason: 'x', status: 'ready' } });
    const admin = (await loadRaffleSummary(raffle.id, 'admin'))!;
    expect(admin).toMatchObject({ sold: 10, free: 1, participants: 1, goalPercent: 25, finance: { received: 26, refunds: 6, costs: 35, profit: -15, minTickets: 40 } });
    const [staff, header] = [await loadRaffleSummary(raffle.id, 'staff'), await loadRaffleHeader(raffle.id, 'staff', now)];
    expect(staff).toMatchObject({ sold: 10, goalPercent: 25 });
    expect(JSON.stringify([staff, header])).not.toMatch(/finance|min_?tickets|prize_?cost|extra_?costs|draw_?seed|SEMILLA/i);
    expect(JSON.stringify(admin)).not.toContain('SEMILLA');
  });

  it('carga un sorteo antiguo sin meta, plazos ni fechas, y su transmisión', async () => {
    const raffle = await createRaffle({ status: 'completed', start_date: null, end_date: null, draw_date: null, ticket_price: null });
    expect(await loadRaffleSummary(raffle.id, 'admin')).toMatchObject({ goalPercent: null, event: null, finance: { costs: 0, minTickets: null } });
    await prisma.live_events.create({ data: { title: 'En vivo', raffle_id: raffle.id, start_at: now } });
    expect((await loadRaffleSummary(raffle.id, 'staff'))!.event).toMatchObject({ title: 'En vivo' });
    expect(await loadRaffleHeader(raffle.id, 'admin', now)).toBeTruthy();
  });
});

describe('boletos e historial', () => {
  it('busca por número y por nombre, de 25 en 25', async () => {
    const [raffle, other, ana, luis] = [await createRaffle(), await createRaffle(), await createUser(), await createUser()];
    await prisma.profiles.update({ where: { id: ana.id }, data: { full_name: 'Ana Quishpe' } });
    for (let i = 1; i <= 26; i += 1) await ticket(raffle.id, luis.id, String(1000 + i));
    await ticket(raffle.id, ana.id, '2000');
    await ticket(other.id, ana.id, '2000');
    expect(await loadRaffleTickets(raffle.id, { page: 1 })).toMatchObject({ total: 27, pages: 2, rows: { length: 25 } });
    expect(await loadRaffleTickets(raffle.id, { page: 99 })).toMatchObject({ page: 2, rows: { length: 2 } });
    const [first] = (await loadRaffleTickets(raffle.id, { page: 1 })).rows;
    expect((await loadRaffleTickets(raffle.id, { q: `#${first.number}`, page: 1 })).rows[0]).toMatchObject({ number: first.number });
    expect((await loadRaffleTickets(raffle.id, { q: 'quishpe', page: 1 })).rows.map((row) => row.number)).toEqual(['2000']);
    expect((await loadRaffleTickets(raffle.id, { q: '1026', page: 1 })).total).toBe(1);
  });

  it('reúne lo del sorteo, sus pagos, ganadores y devoluciones, y nada de otro', async () => {
    const [raffle, other, buyer, admin] = [await createRaffle(), await createRaffle(), await createUser(), await createUser('admin')];
    await prisma.profiles.update({ where: { id: admin.id }, data: { full_name: 'Ana Vera' } });
    const [payment, foreign] = [await pay(raffle.id, buyer.id), await pay(other.id, buyer.id)];
    const winner = await prisma.winners.create({ data: { raffle_id: raffle.id, user_id: buyer.id } });
    const refund = await prisma.refunds.create({ data: { transaction_id: payment.id, user_id: buyer.id, raffle_id: raffle.id, amount: 20, reason: 'x' } });
    const log = (action: string, entity_type: string, entity_id: string, minute: number, actor_id: string | null = admin.id) =>
      prisma.audit_logs.create({ data: { action, entity_type, entity_id, actor_id, actor_role: actor_id ? 'admin' : 'system', data: { seed: 'SEMILLA' }, created_at: new Date(Date.UTC(2027, 0, 1, 0, minute)) } });
    await log('raffle.create', 'raffle', raffle.id, 1);
    await log('payment.approve', 'payment', payment.id, 2);
    await log('raffle.draw', 'raffle', raffle.id, 3, null);
    await log('winner.contacted', 'winner', winner.id, 4);
    await log('refund.pay', 'refund', refund.id, 5);
    await log('payment.approve', 'payment', foreign.id, 6);
    await log('raffle.create', 'raffle', other.id, 7);
    const page = await loadRaffleHistory(raffle.id, 1);
    expect(page.rows.map((row) => row.text)).toEqual([
      'Ana Vera pagó una devolución', 'Ana Vera registró un contacto con el ganador', 'El sistema realizó el sorteo', 'Ana Vera aprobó un pago', 'Ana Vera creó el sorteo',
    ]);
    expect(page.total).toBe(5);
    expect(JSON.stringify(page)).not.toContain('SEMILLA');
  });
});

describe('lista de sorteos', () => {
  it('filtra, busca, pagina y dice en qué etapa va cada uno', async () => {
    for (let i = 0; i < 26; i += 1) await createRaffle({ title: `Moto ${i}` });
    await createRaffle({ title: 'Viaje', status: 'draft' });
    await createRaffle({ title: 'Casa', status: 'completed', min_tickets: 98765 });
    const first = await loadRaffleList('admin', { page: 1 }, now);
    expect(first).toMatchObject({ total: 26, pages: 2, rows: { length: 25 }, counts: { 'en-curso': 26, borradores: 1, terminados: 1, todos: 28 } });
    expect(first.rows[0].stage.now).toBe('Se venden boletos.');
    expect((await loadRaffleList('admin', { state: 'todos', q: 'viaje', page: 1 }, now)).rows.map((row) => row.title)).toEqual(['Viaje']);
    const staff = await loadRaffleList('staff', { state: 'todos', page: 1 }, now);
    expect(staff.total).toBe(27);
    expect(staff.counts.borradores).toBe(0);
    expect((await loadRaffleList('staff', { state: 'borradores', page: 1 }, now)).total).toBe(0);
    expect(JSON.stringify(await loadRaffleList('staff', { state: 'terminados', page: 1 }, now))).not.toMatch(/min_?tickets|98765/i);
    expect((await loadRaffleList('participant', { state: 'todos', page: 1 }, now)).total).toBe(0);
  });
});
