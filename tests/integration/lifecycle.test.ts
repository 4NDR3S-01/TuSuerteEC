import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase, uniqueReference } from './helpers';
import { createRaffle as createRaffleAction, setRaffleStatus, updateRaffle, type RaffleInput } from '../../src/lib/actions/admin';
import { createManualTransferPayment } from '../../src/app/(app)/app/sorteos/[id]/actions';
import { approveManualPayment, rejectManualPayment } from '../../src/lib/payments/approve-manual-payment';
import { computeEntriesHash } from '../../src/lib/raffle/draw-algorithm';
import { createRaffleEntries, type EntrySource } from '../../src/lib/raffle/entries';
import { advanceAllRaffles, advanceRaffle } from '../../src/lib/raffle/lifecycle';
import { updateSettings } from '../../src/lib/actions/settings';

beforeEach(resetDatabase);

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function sell(raffleId: string, userId: string, count: number, entrySource: EntrySource = 'manual_purchase') {
  await prisma.$transaction((tx) => createRaffleEntries(tx, { raffleId, userId, entrySource, count }));
}

const load = (id: string) => prisma.raffles.findUniqueOrThrow({ where: { id } });
const after = (date: Date, ms: number) => new Date(date.getTime() + ms);

/** Sorteo con boletos vendidos y un instante justo después del fin de la venta */
async function readyRaffle(overrides: Parameters<typeof createRaffle>[0] = {}, tickets = 3) {
  const raffle = await createRaffle({ entry_mode: 'tickets_only', ...overrides });
  const buyer = await createUser();
  if (tickets > 0) await sell(raffle.id, buyer.id, tickets);
  return { raffle, buyer, closing: after(raffle.end_date!, 1000) };
}

describe('fin de la venta y revisión de pagos', () => {
  it('no hace nada antes de la fecha de cierre', async () => {
    const { raffle } = await readyRaffle();
    expect(await advanceRaffle(raffle.id, new Date())).toBe('none');
    expect((await load(raffle.id)).status).toBe('active');
  });

  it('al terminar la venta pasa a verifying y no acepta pagos nuevos', async () => {
    const { raffle, buyer, closing } = await readyRaffle();
    const method = await createPaymentMethod();
    expect(await advanceRaffle(raffle.id, closing)).toBe('verifying');
    actAs(buyer);
    const result = await createManualTransferPayment(raffle.id, { paymentMethodId: method.id, reference: uniqueReference(), tickets: 1 });
    expect(result.success).toBe(false);
    expect(await prisma.payment_transactions.count()).toBe(0);
  });

  it('aprueba en verifying un pago enviado a tiempo, emite el boleto y cuenta para la meta', async () => {
    const { raffle, buyer, closing } = await readyRaffle({ min_tickets: 3 }, 2);
    const method = await createPaymentMethod();
    actAs(buyer);
    const request = await createManualTransferPayment(raffle.id, { paymentMethodId: method.id, reference: uniqueReference(), tickets: 1 });
    await advanceRaffle(raffle.id, closing);
    expect(await advanceRaffle(raffle.id, closing)).toBe('waiting_review');
    actAs(await createUser('staff'));
    expect((await approveManualPayment({ transactionId: request.transactionId as string })).success).toBe(true);
    expect(await prisma.raffle_entries.count()).toBe(3);
    expect(await advanceRaffle(raffle.id, closing)).toBe('closed');
  });

  it('con pagos pendientes espera y alerta una sola vez pasado el plazo', async () => {
    const admin = await createUser('admin');
    const staff = await createUser('staff');
    const { raffle, buyer, closing } = await readyRaffle();
    const method = await createPaymentMethod();
    actAs(buyer);
    await createManualTransferPayment(raffle.id, { paymentMethodId: method.id, reference: uniqueReference(), tickets: 1 });
    await advanceAllRaffles(closing);
    const teamNotices = () => prisma.notifications.count({ where: { user_id: { in: [admin.id, staff.id] }, dedupe_key: { startsWith: 'review-late' } } });
    expect(await teamNotices()).toBe(0);
    for (const hours of [25, 26, 200]) await advanceAllRaffles(after(raffle.end_date!, hours * HOUR));
    expect((await load(raffle.id)).status).toBe('verifying');
    expect(await teamNotices()).toBe(2);
    expect((await prisma.payment_transactions.findFirstOrThrow()).status).toBe('pending');
  });

  it('una compra simultánea al cierre entra antes o se rechaza', async () => {
    const method = await createPaymentMethod();
    const buyer = await createUser();
    actAs(buyer);
    const accepted: boolean[] = [];
    for (let i = 0; i < 20; i += 1) {
      const raffle = await createRaffle({ entry_mode: 'tickets_only', end_date: new Date(Date.now() + 60) });
      await sell(raffle.id, buyer.id, 1);
      const [purchase] = await Promise.all([
        wait(Math.max(0, raffle.end_date!.getTime() - Date.now() - i * 2)).then(() =>
          createManualTransferPayment(raffle.id, { paymentMethodId: method.id, reference: uniqueReference(), tickets: 1 })),
        wait(Math.max(0, raffle.end_date!.getTime() - Date.now())).then(async () => {
          // El temporizador puede despertar una fracción antes de la hora
          while ((await advanceRaffle(raffle.id, new Date())) === 'none') await wait(1);
          await advanceRaffle(raffle.id, new Date());
        }),
      ]);
      const pending = await prisma.payment_transactions.count({ where: { raffle_id: raffle.id } });
      expect(pending).toBe(purchase.success ? 1 : 0);
      expect((await load(raffle.id)).status).toBe(purchase.success ? 'verifying' : 'closed');
      accepted.push(purchase.success);
    }
    // La prueba solo dice algo si se dieron los dos desenlaces
    expect(new Set(accepted).size).toBe(2);
  });
});

describe('meta mínima', () => {
  it('meta alcanzada: cierra y publica el compromiso', async () => {
    const { raffle, closing } = await readyRaffle({ min_tickets: 3 });
    await advanceRaffle(raffle.id, closing);
    expect(await advanceRaffle(raffle.id, closing)).toBe('closed');
    const closed = await load(raffle.id);
    expect(closed.draw_commitment).toMatch(/^[0-9a-f]{64}$/);
    expect(closed.draw_seed).toBeNull();
    expect(closed.draw_date).toEqual(raffle.draw_date);
  });

  it('meta no alcanzada: posterga 7 días una sola vez y luego cancela', async () => {
    const { raffle, buyer, closing } = await readyRaffle({ min_tickets: 4 });
    await advanceRaffle(raffle.id, closing);
    expect(await advanceRaffle(raffle.id, closing)).toBe('postponed');
    const postponed = await load(raffle.id);
    expect(postponed).toMatchObject({ status: 'active', postponed_count: 1 });
    expect(postponed.end_date).toEqual(after(raffle.end_date!, 7 * DAY));
    expect(postponed.draw_date).toEqual(after(raffle.draw_date!, 7 * DAY));
    expect(await prisma.notifications.count({ where: { user_id: buyer.id } })).toBe(1);

    const second = after(postponed.end_date!, 1000);
    await advanceRaffle(raffle.id, second);
    expect(await advanceRaffle(raffle.id, second)).toBe('canceled');
    const canceled = await load(raffle.id);
    expect(canceled.status).toBe('canceled');
    expect(canceled.cancel_reason).toMatch(/meta/);
    expect(await prisma.notifications.count({ where: { user_id: buyer.id } })).toBe(2);
  });

  it('los boletos de suscriptores no cuentan para la meta', async () => {
    const { raffle, closing } = await readyRaffle({ entry_mode: 'hybrid', min_tickets: 4 });
    await sell(raffle.id, (await createUser()).id, 5, 'subscription');
    await advanceRaffle(raffle.id, closing);
    expect(await advanceRaffle(raffle.id, closing)).toBe('postponed');
  });

  it('sin meta y sin boletos sigue el mismo camino', async () => {
    const { raffle, closing } = await readyRaffle({}, 0);
    await advanceRaffle(raffle.id, closing);
    expect(await advanceRaffle(raffle.id, closing)).toBe('postponed');
  });

  it('tras estar apagado 30 días posterga desde ahora', async () => {
    const { raffle } = await readyRaffle({ min_tickets: 4 });
    const now = after(raffle.end_date!, 30 * DAY);
    await advanceAllRaffles(now);
    const postponed = await load(raffle.id);
    expect(postponed.status).toBe('active');
    expect(postponed.end_date).toEqual(after(now, 7 * DAY));
    expect(postponed.draw_date!.getTime() - postponed.end_date!.getTime()).toBe(raffle.draw_date!.getTime() - raffle.end_date!.getTime());
  });
});

describe('ejecución automática', () => {
  it('deja al menos 1 hora entre compromiso y sorteo', async () => {
    const { raffle, buyer } = await readyRaffle();
    const late = after(raffle.draw_date!, 5 * HOUR);
    await advanceAllRaffles(late);
    const closed = await load(raffle.id);
    expect(closed.status).toBe('closed');
    expect(closed.draw_date).toEqual(after(late, HOUR));
    expect(await prisma.notifications.count({ where: { user_id: buyer.id } })).toBe(1);
    await advanceAllRaffles(after(late, HOUR));
    expect((await load(raffle.id)).status).toBe('drawn');
  });

  it('sortea a la hora sin intervención, una sola vez con dos procesos', async () => {
    const { raffle, buyer, closing } = await readyRaffle({ total_winners: 2 });
    await advanceAllRaffles(closing);
    expect((await load(raffle.id)).status).toBe('closed');
    await Promise.all([advanceAllRaffles(raffle.draw_date!), advanceAllRaffles(raffle.draw_date!)]);
    expect((await load(raffle.id)).status).toBe('drawn');
    const winners = await prisma.winners.findMany({ orderBy: { draw_order: 'asc' } });
    expect(winners.map((winner) => winner.draw_order)).toEqual([1, 2]);
    expect(winners[0].claim_deadline).toEqual(after(raffle.draw_date!, 7 * DAY));
    expect(await prisma.audit_logs.findFirstOrThrow({ where: { action: 'raffle.draw' } })).toMatchObject({ actor_id: null, actor_role: 'system' });
    expect(await prisma.notifications.count({ where: { user_id: buyer.id, type: 'prize' } })).toBe(2);
  });

  it('suspender una cuenta no le quita sus boletos y la huella coincide con la lista pública', async () => {
    const { raffle, buyer, closing } = await readyRaffle();
    const suspended = await createUser();
    await sell(raffle.id, suspended.id, 5);
    await prisma.users.update({ where: { id: suspended.id }, data: { suspended_at: new Date() } });
    await advanceAllRaffles(closing);
    const eligible = await prisma.raffle_entries.findMany({ where: { raffle_id: raffle.id, eligible: true } });
    expect(new Set(eligible.map((entry) => entry.user_id))).toEqual(new Set([buyer.id, suspended.id]));
    expect((await load(raffle.id)).entries_hash).toBe(await computeEntriesHash(eligible.map((entry) => entry.ticket_number)));
  });

  it('en pausa no avanza; si falla la integridad se pausa sola y alerta', async () => {
    const admin = await createUser('admin');
    const { raffle, closing } = await readyRaffle();
    await prisma.raffles.update({ where: { id: raffle.id }, data: { automation_paused_at: new Date() } });
    expect(await advanceRaffle(raffle.id, closing)).toBe('none');
    await prisma.raffles.update({ where: { id: raffle.id }, data: { automation_paused_at: null } });
    await advanceAllRaffles(closing);
    await prisma.raffle_entries.create({ data: { raffle_id: raffle.id, user_id: (await createUser()).id, ticket_number: '999999', eligible: true } });
    await advanceRaffle(raffle.id, raffle.draw_date!);
    const stopped = await load(raffle.id);
    expect(stopped.status).toBe('closed');
    expect(stopped.automation_paused_at).not.toBeNull();
    expect(await prisma.winners.count()).toBe(0);
    expect(await prisma.notifications.count({ where: { user_id: admin.id } })).toBe(1);
  });

  it('un sorteo con error no detiene a los demás', async () => {
    const broken = await createRaffle({ status: 'closed', draw_date: new Date(Date.now() - HOUR) });
    const { raffle } = await readyRaffle({ end_date: new Date(Date.now() - 1000), draw_date: new Date(Date.now() + 30 * HOUR) }, 0);
    await expect(advanceAllRaffles(new Date())).rejects.toThrow(broken.id);
    expect((await load(raffle.id)).postponed_count).toBe(1);
  });
});

describe('publicación y cambios', () => {
  const start = Date.now();
  const input = (overrides: Partial<RaffleInput> = {}): RaffleInput => ({
    title: 'Moto', description: null, prize_description: 'Una moto', prize_category: 'vehicles', photos: [],
    start_date: null, end_date: new Date(start + 5 * DAY).toISOString(), draw_date: new Date(start + 7 * DAY).toISOString(),
    entry_mode: 'tickets_only', total_winners: 1, max_entries_per_user: null, ticket_price: 3, min_tickets: 100, min_amount: 300, status: 'active', ...overrides,
  });

  it('al publicar exige meta y separación mínima, y guarda copia de los plazos', async () => {
    actAs(await createUser('admin'));
    expect((await createRaffleAction(input({ min_tickets: null }))).error).toMatch(/meta/);
    expect((await createRaffleAction(input({ entry_mode: 'hybrid', min_tickets: 0 }))).error).toMatch(/meta/);
    expect((await createRaffleAction(input({ draw_date: new Date(start + 5 * DAY + 24.5 * HOUR).toISOString() }))).error).toMatch(/25 horas/);
    expect((await createRaffleAction(input({ entry_mode: 'subscribers_only', min_tickets: null, ticket_price: null }))).error).toBeNull();
    // Un borrador puede quedar incompleto, pero no publicarse así
    expect((await createRaffleAction(input({ status: 'draft', min_tickets: null, title: 'Borrador' }))).error).toBeNull();
    const draft = await prisma.raffles.findFirstOrThrow({ where: { title: 'Borrador' } });
    expect((await setRaffleStatus(draft.id, 'active')).error).toMatch(/meta/);

    expect((await createRaffleAction(input({ title: 'Publicado' }))).error).toBeNull();
    await updateSettings('raffles', { reviewHours: 48, postponeDays: 3, claimDays: 2 });
    expect(await prisma.raffles.findFirstOrThrow({ where: { title: 'Publicado' } })).toMatchObject({ review_hours: 24, postpone_days: 7, claim_days: 7 });
  });

  it('con participaciones la meta solo baja', async () => {
    const admin = await createUser('admin');
    actAs(admin);
    await createRaffleAction(input());
    const raffle = await prisma.raffles.findFirstOrThrow();
    await sell(raffle.id, (await createUser()).id, 1);
    expect((await updateRaffle(raffle.id, input({ min_tickets: 101 }))).error).toMatch(/meta/);
    expect((await updateRaffle(raffle.id, input({ min_tickets: null }))).error).toMatch(/meta/);
    expect((await updateRaffle(raffle.id, input({ min_tickets: 50 }))).error).toBeNull();
  });

  it('publicado y sin ventas, no puede quedar sin meta ni con el cierre en el pasado', async () => {
    actAs(await createUser('admin'));
    await createRaffleAction(input());
    const raffle = await prisma.raffles.findFirstOrThrow();
    expect((await updateRaffle(raffle.id, input({ min_tickets: null }))).error).toMatch(/meta/);
    const past = { end_date: new Date(start - DAY).toISOString(), draw_date: new Date(start + 2 * DAY).toISOString() };
    expect((await updateRaffle(raffle.id, input({ ...past, description: 'Texto nuevo' }))).error).toMatch(/ya pasó/);
    expect((await updateRaffle(raffle.id, input({ min_tickets: 80 }))).error).toBeNull();
  });

  it('un sorteo antiguo ya realizado, sin fechas ni categoría, permite corregir textos', async () => {
    actAs(await createUser('admin'));
    const raffle = await createRaffle({ status: 'completed', end_date: null, draw_date: null, start_date: null, prize_category: null });
    const same = { prize_description: raffle.prize_description, entry_mode: raffle.entry_mode, ticket_price: raffle.ticket_price, total_winners: raffle.total_winners, max_entries_per_user: null, start_date: null, end_date: null, draw_date: null, prize_category: 'other' };
    expect((await updateRaffle(raffle.id, input({ ...same, description: 'Texto corregido' }))).error).toBeNull();
    expect((await prisma.raffles.findUniqueOrThrow({ where: { id: raffle.id } })).description).toBe('Texto corregido');
    expect((await updateRaffle(raffle.id, input({ ...same, ticket_price: 9 }))).error).toMatch(/ya se ejecutó/);
  });

  it('un formulario abierto antes de otro cambio no lo sobrescribe', async () => {
    actAs(await createUser('admin'));
    await createRaffleAction(input());
    const raffle = await prisma.raffles.findFirstOrThrow();
    const version = raffle.updated_at.toISOString();
    expect((await updateRaffle(raffle.id, input({ min_tickets: 80, version }))).error).toBeNull();
    expect((await updateRaffle(raffle.id, input({ min_tickets: 100, version }))).error).toMatch(/cambió/);
    expect((await load(raffle.id)).min_tickets).toBe(80);
  });

  it('avisa a los participantes cuando el administrador cambia las fechas', async () => {
    actAs(await createUser('admin'));
    await createRaffleAction(input());
    const raffle = await prisma.raffles.findFirstOrThrow();
    const buyer = await createUser();
    await sell(raffle.id, buyer.id, 1);
    const notices = () => prisma.notifications.count({ where: { user_id: buyer.id, title: 'Cambio de fecha del sorteo' } });
    expect((await updateRaffle(raffle.id, input({ title: 'Otro título' }))).error).toBeNull();
    expect(await notices()).toBe(0);
    expect((await updateRaffle(raffle.id, input({ draw_date: new Date(start + 9 * DAY).toISOString() }))).error).toBeNull();
    expect(await notices()).toBe(1);
  });

  it('una edición simultánea al cierre se valida contra el estado nuevo', async () => {
    actAs(await createUser('admin'));
    const method = await createPaymentMethod();
    for (let i = 0; i < 10; i += 1) {
      const title = `Sorteo ${i}`;
      await createRaffleAction(input({ title, min_tickets: 1 }));
      const raffle = await prisma.raffles.findFirstOrThrow({ where: { title } });
      const buyer = await createUser();
      await sell(raffle.id, buyer.id, 1);
      await prisma.payment_transactions.create({ data: { user_id: buyer.id, raffle_id: raffle.id, payment_method_id: method.id, transaction_type: 'raffle_ticket', amount: 300, status: 'approved' } });
      const closing = after(raffle.end_date!, 1000);
      await advanceRaffle(raffle.id, closing);
      const [edit, outcome] = await Promise.all([
        updateRaffle(raffle.id, input({ title, min_tickets: 1, total_winners: 3 })),
        advanceRaffle(raffle.id, closing),
      ]);
      expect(outcome).toBe('closed');
      const final = await load(raffle.id);
      // Si la edición se confirmó, fue antes del cierre; nunca después
      expect(final.total_winners).toBe(edit.error ? 1 : 3);
      if (!edit.error) expect(final.updated_at.getTime()).toBeGreaterThanOrEqual(final.created_at.getTime());
      expect((await updateRaffle(raffle.id, input({ title, min_tickets: 1, total_winners: 5 }))).error).toMatch(/ganadores/);
    }
  });

  it('nadie cierra ni finaliza a mano, y el botón de respaldo espera 10 minutos', async () => {
    const { executeRaffleDrawAction } = await import('../../src/app/(sorteo-live)/sorteo/[id]/ejecutar/actions');
    actAs(await createUser('admin'));
    const { raffle, closing } = await readyRaffle();
    expect((await setRaffleStatus(raffle.id, 'closed')).error).toBeTruthy();
    await advanceAllRaffles(closing);
    await prisma.raffles.update({ where: { id: raffle.id }, data: { draw_date: new Date(Date.now() - 5 * 60_000) } });
    expect((await executeRaffleDrawAction(raffle.id)).error).toMatch(/10 minutos/);
    await prisma.raffles.update({ where: { id: raffle.id }, data: { draw_date: new Date(Date.now() - 11 * 60_000) } });
    expect((await executeRaffleDrawAction(raffle.id)).success).toBe(true);
    expect((await setRaffleStatus(raffle.id, 'completed')).error).toBeTruthy();
  });

  it('rechazar el último pago pendiente permite continuar', async () => {
    const { raffle, buyer, closing } = await readyRaffle();
    const method = await createPaymentMethod();
    actAs(buyer);
    const request = await createManualTransferPayment(raffle.id, { paymentMethodId: method.id, reference: uniqueReference(), tickets: 1 });
    await advanceAllRaffles(closing);
    actAs(await createUser('staff'));
    await rejectManualPayment({ transactionId: request.transactionId as string, rejectionReason: 'No llegó', moneyReceived: false });
    await advanceAllRaffles(closing);
    expect((await load(raffle.id)).status).toBe('closed');
  });
});
