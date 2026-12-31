import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase } from './helpers';
import { loadInbox } from '../../src/lib/ops/inbox';
import { getInbox } from '../../src/lib/actions/ops';
import { runTick } from '../../src/worker/tick';

const NOW = new Date('2027-03-10T15:00:00Z');
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(NOW.getTime() - hours * HOUR);
const ahead = (hours: number) => ago(-hours);

let admin: { id: string; role: string };
let staff: { id: string; role: string };
let buyer: { id: string; role: string };
let methodId: string;

beforeEach(async () => {
  await resetDatabase();
  vi.unstubAllEnvs();
  vi.stubEnv('SMTP_HOST', 'smtp.test.local');
  [admin, staff, buyer] = [await createUser('admin'), await createUser('staff'), await createUser()];
  methodId = (await createPaymentMethod()).id;
  await prisma.worker_status.create({ data: { id: 'main', heartbeat_at: NOW } });
});

const raffle = (overrides: Parameters<typeof createRaffle>[0] = {}) => createRaffle({ title: 'Moto', end_date: ahead(24 * 6), draw_date: ahead(24 * 8), ...overrides });
const payment = (raffleId: string | null, createdAt = ago(1), userId = buyer.id) =>
  prisma.payment_transactions.create({
    data: { user_id: userId, payment_method_id: methodId, transaction_type: raffleId ? 'raffle_ticket' : 'subscription', amount: 2, raffle_id: raffleId, created_at: createdAt },
  });
const winner = (raffleId: string, status: string, extra = {}) =>
  prisma.winners.create({ data: { raffle_id: raffleId, user_id: buyer.id, prize_position: 1, status, claim_deadline: ahead(48), ...extra } });
const refund = async (status: string, reminders = 0) => {
  const { id } = await payment(null);
  await prisma.payment_transactions.update({ where: { id }, data: { status: 'rejected' } });
  return prisma.refunds.create({ data: { transaction_id: id, user_id: buyer.id, amount: 6, reason: 'Pago tardío', status, reminders_sent: reminders, created_at: ago(5) } });
};
const levels = async (user = admin) => Object.fromEntries((await loadInbox(user, NOW)).items.map((item) => [item.id, item.level]));

describe('bandeja del equipo', () => {
  it('sin pendientes queda vacía y anuncia lo próximo que hará el sistema', async () => {
    await raffle({ end_date: ahead(5) });
    await raffle({ title: 'Consola', status: 'closed', draw_date: ahead(30) });
    await raffle({ title: 'Borrador', end_date: ahead(1), status: 'draft', updated_at: NOW });
    const inbox = await loadInbox(admin, NOW);
    expect(inbox).toMatchObject({ items: [], total: 0 });
    expect(inbox.upcoming.map((event) => event.at)).toEqual([ahead(5).toISOString(), ahead(30).toISOString()]);
    expect(inbox.upcoming[0].text).toContain('Moto');
  });

  it('agrupa los pagos por sorteo y abre el más antiguo', async () => {
    const { id } = await raffle();
    const oldest = await payment(id, ago(9));
    for (const hours of [3, 2, 1]) await payment(id, ago(hours));
    const plan = await payment(null);
    const { items } = await loadInbox(admin, NOW);
    expect(items.map((item) => item.id)).toEqual([`payments:${id}`, 'payments:plans']);
    expect(items[0]).toMatchObject({ level: 'today', title: '4 pagos de "Moto"', since: ago(9).toISOString() });
    expect(items[0].href).toBe(`/administrador/dinero/pagos?sorteo=${id}&pago=${oldest.id}`);
    expect(items[1].href).toContain(plan.id);
    expect((await loadInbox(staff, NOW)).items[0].href).toBe(`/staff/pagos?sorteo=${id}&pago=${oldest.id}`);
  });

  it('un pago fuera de plazo es urgente y no se repite', async () => {
    const { id } = await raffle({ status: 'verifying', end_date: ago(25), review_hours: 24 });
    await payment(id);
    expect(await levels()).toEqual({ [`review-late:${id}`]: 'urgent' });
  });

  it('no propone revisar un pago propio, pero avisa si detiene un sorteo', async () => {
    const own = await raffle();
    await payment(own.id, ago(1), staff.id);
    expect(await levels(staff)).toEqual({});
    expect(await levels(admin)).toEqual({ [`payments:${own.id}`]: 'today' });
    await prisma.raffles.update({ where: { id: own.id }, data: { status: 'verifying', end_date: ago(30), review_hours: 24 } });
    const [item] = (await loadInbox(staff, NOW)).items;
    expect(item.detail).toContain('otra persona');
  });

  it('distingue sorteos atrasados, en pausa y detenidos por seguridad', async () => {
    const late = await raffle({ status: 'closed', draw_date: ago(0.2) });
    const onTime = await raffle({ status: 'closed', draw_date: ago(0.1) });
    const paused = await raffle({ status: 'closed', automation_paused_at: ago(2), pause_reason: 'Reclamo' });
    const stopped = await raffle({ status: 'closed', automation_paused_at: ago(3), pause_reason: 'Las participaciones cambiaron' });
    await prisma.audit_logs.create({ data: { actor_role: 'system', action: 'raffle.pause', entity_type: 'raffle', entity_id: stopped.id, created_at: ago(3) } });
    const result = await levels();
    expect(result).toEqual({ [`integrity:${stopped.id}`]: 'urgent', [`draw-late:${late.id}`]: 'urgent', [`paused:${paused.id}`]: 'today' });
    expect(result).not.toHaveProperty(`draw-late:${onTime.id}`);
    expect((await loadInbox(admin, NOW)).upcoming).toEqual([]);
    expect(await levels(staff)).toEqual({});
  });

  it('separa ganadores por contactar, sin avisos recibidos y por entregar', async () => {
    const { id } = await raffle({ status: 'drawn' });
    const contact = await winner(id, 'pending_contact');
    const unreached = await winner(id, 'pending_contact', { prize_position: 2 });
    const deliver = await winner(id, 'accepted', { prize_position: 3, accepted_at: ago(4) });
    const waiting = await winner(id, 'contacted', { prize_position: 4 });
    await winner(id, 'forfeited', { prize_position: 5 });
    await prisma.notifications.create({ data: { user_id: staff.id, title: 'x', message: 'y', dedupe_key: `prize-unreached:${unreached.id}` } });
    expect(await levels(staff)).toEqual({ [`unreached:${unreached.id}`]: 'urgent', [`deliver:${deliver.id}`]: 'today', [`contact:${contact.id}`]: 'today', [`waiting:${waiting.id}`]: 'later' });
    // Nadie gestiona su propio premio
    await prisma.profiles.update({ where: { id: contact.user_id }, data: { role: 'staff' } });
    expect(await levels({ ...staff, id: contact.user_id })).not.toHaveProperty(`contact:${contact.id}`);
    expect((await loadInbox(staff, NOW)).items.find((item) => item.id.startsWith('deliver'))!.href).toBe(`/staff/ganadores?ganador=${deliver.id}`);
    expect((await loadInbox(admin, NOW)).items.find((item) => item.id.startsWith('deliver'))!.href).toBe(`/administrador/personas/ganadores?ganador=${deliver.id}`);
  });

  it('las devoluciones y la clave de cifrado son solo del administrador', async () => {
    vi.stubEnv('DATA_ENCRYPTION_KEY', '');
    const ready = await refund('ready');
    const stuck = await refund('requested', 3);
    await refund('requested', 1);
    await refund('paid');
    expect(await levels()).toEqual({ 'refund-key': 'urgent', [`refund:${ready.id}`]: 'today', [`refund-stuck:${stuck.id}`]: 'later' });
    expect(await levels(staff)).toEqual({});
  });

  it('avisa de correos fallidos o sin configurar', async () => {
    await prisma.email_outbox.create({ data: { to_email: 'a@test.local', subject: 'x', body_text: 'x', body_html: 'x', status: 'failed' } });
    expect(await levels()).toEqual({ 'mail-failed': 'urgent' });
    vi.stubEnv('SMTP_HOST', '');
    expect(await levels()).toEqual({ 'mail-failed': 'urgent', 'mail-config': 'later' });
    const { health } = await loadInbox(admin, NOW);
    expect(health.ok).toBe(false);
    expect(health.checks.find((check) => check.id === 'mail')!.ok).toBe(false);
    expect((await loadInbox(staff, NOW)).health.checks.map((check) => check.id)).toEqual(['worker']);
  });

  it('recuerda borradores olvidados', async () => {
    const old = await raffle({ status: 'draft' });
    await raffle({ status: 'draft', updated_at: ago(24) });
    await prisma.$executeRaw`UPDATE raffles SET updated_at = ${ago(24 * 8)} WHERE id = ${old.id}::uuid`;
    expect(await levels()).toEqual({ [`draft-old:${old.id}`]: 'later' });
  });

  it('avisa de una meta lejana solo en las últimas 48 horas y solo al administrador', async () => {
    const { id } = await raffle({ min_tickets: 100, end_date: ahead(47) });
    await prisma.raffle_entries.createMany({ data: Array.from({ length: 49 }, (_, i) => ({ raffle_id: id, user_id: buyer.id, ticket_number: `T${i}` })) });
    const item = (await loadInbox(admin, NOW)).items[0];
    expect(item).toMatchObject({ id: `goal-low:${id}`, level: 'later' });
    expect(item.detail).toContain('49 %');
    expect(await levels(staff)).toEqual({});
    await prisma.raffles.update({ where: { id }, data: { end_date: ahead(49) } });
    expect(await levels()).toEqual({});
    await prisma.raffles.update({ where: { id }, data: { end_date: ahead(47) } });
    await prisma.raffle_entries.create({ data: { raffle_id: id, user_id: buyer.id, ticket_number: 'T50' } });
    expect(await levels()).toEqual({});
  });

  it('ordena por urgencia y luego por antigüedad', async () => {
    const recent = await raffle();
    const old = await raffle({ title: 'Consola' });
    const late = await raffle({ title: 'Viaje', status: 'verifying', end_date: ago(30), review_hours: 1 });
    await payment(recent.id, ago(1));
    await payment(old.id, ago(20));
    await payment(late.id, ago(0.5));
    expect((await loadInbox(staff, NOW)).items.map((item) => item.id)).toEqual([`review-late:${late.id}`, `payments:${old.id}`, `payments:${recent.id}`]);
  });

  it('el staff nunca recibe la meta en cantidad y el participante no recibe nada', async () => {
    const { id } = await raffle({ min_tickets: 98765, prize_cost: 54321, end_date: ahead(10) });
    await payment(id);
    expect(JSON.stringify(await loadInbox(staff, NOW))).not.toMatch(/98765|54321/);
    expect(await loadInbox(buyer, NOW)).toMatchObject({ items: [], total: 0, upcoming: [] });
  });
});

describe('campana del equipo', () => {
  it('no responde a quien no es del equipo', async () => {
    const { id } = await raffle();
    await payment(id);
    actAs(null);
    expect(await getInbox()).toEqual({ items: [], total: 0, workerDown: false, counts: { payments: 0, winners: 0, refunds: 0 } });
    actAs(buyer);
    expect(await getInbox()).toEqual({ items: [], total: 0, workerDown: false, counts: { payments: 0, winners: 0, refunds: 0 } });
    actAs(staff);
    expect((await getInbox()).total).toBeGreaterThan(0);
  });

  it('avisa si el proceso lleva 3 minutos detenido y deja de avisar cuando vuelve', async () => {
    actAs(admin);
    await prisma.worker_status.deleteMany();
    const down = async () => { const inbox = await getInbox(); expect(inbox.items.some((item) => item.id === 'worker')).toBe(inbox.workerDown); return inbox.workerDown; };
    expect(await down()).toBe(true);
    await runTick(new Date(Date.now() - 4 * 60_000), []);
    expect(await down()).toBe(true);
    await runTick(new Date(), []);
    expect(await down()).toBe(false);
  });
});
