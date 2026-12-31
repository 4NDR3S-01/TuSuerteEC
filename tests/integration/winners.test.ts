import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createRaffle, createUser, prisma, resetDatabase } from './helpers';
import { markWinnerDelivered, registerContact, setWinnerTestimonial } from '../../src/lib/actions/admin';
import { acceptMyPrize, declineMyPrize, disqualifyWinner, registerAcceptance } from '../../src/lib/actions/prizes';
import { pauseRaffle, resumeRaffle } from '../../src/lib/actions/raffle-control';
import { SYSTEM_ACTOR } from '../../src/lib/audit';
import { selectWinningTickets, verifyDraw } from '../../src/lib/raffle/draw-algorithm';
import { createRaffleEntries } from '../../src/lib/raffle/entries';
import { advanceAllRaffles, advanceRaffle } from '../../src/lib/raffle/lifecycle';
import { closeRaffle, executeRaffleDraw } from '../../src/lib/raffle/raffle-algorithm';
import { acceptPrize, forfeitPrize, processPrizeDeadlines } from '../../src/lib/raffle/winners';

beforeEach(resetDatabase);

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = new Date();
const at = (ms: number) => new Date(NOW.getTime() + ms);

/** Sorteo ya realizado en NOW, con un boleto por persona */
async function drawn({ people = 5, winners = 1 } = {}) {
  const raffle = await createRaffle({ entry_mode: 'tickets_only', total_winners: winners, claim_days: 7 });
  for (let i = 0; i < people; i += 1) {
    const user = await createUser();
    await prisma.$transaction((tx) => createRaffleEntries(tx, { raffleId: raffle.id, userId: user.id, entrySource: 'manual_purchase', count: 1 }));
  }
  await prisma.$transaction((tx) => closeRaffle(tx, raffle.id, SYSTEM_ACTOR, NOW));
  await executeRaffleDraw(raffle.id, SYSTEM_ACTOR, NOW);
  const { draw_seed: seed } = await prisma.raffles.findUniqueOrThrow({ where: { id: raffle.id } });
  const entries = await prisma.raffle_entries.findMany({ where: { raffle_id: raffle.id } });
  const order = await selectWinningTickets(entries.map((entry) => entry.ticket_number), entries.length, seed!);
  return { raffle, seed: seed!, order, ownerOf: (ticket: string) => entries.find((entry) => entry.ticket_number === ticket)!.user_id };
}

const listWinners = (raffleId: string) =>
  prisma.winners.findMany({ where: { raffle_id: raffleId }, orderBy: { draw_order: 'asc' }, include: { raffle_entries: { select: { ticket_number: true, is_winner: true } } } });

/** Sorteo con los boletos de cada persona elegidos según el orden del cálculo: `owners[i]` tiene el puesto i + 1 */
async function drawnFor(owners: string[], { winners = 1, algorithm = 'sha256-v2' as string | null } = {}) {
  const raffle = await createRaffle({ entry_mode: 'tickets_only', total_winners: winners, claim_days: 7, draw_algorithm: algorithm });
  const users = Object.fromEntries(await Promise.all(Array.from(new Set(owners)).map(async (name) => [name, await createUser()] as const)));
  const temporary = Object.values(users)[0];
  await prisma.$transaction((tx) => createRaffleEntries(tx, { raffleId: raffle.id, userId: temporary.id, entrySource: 'manual_purchase', count: owners.length }));
  await prisma.$transaction((tx) => closeRaffle(tx, raffle.id, SYSTEM_ACTOR, NOW));
  const { seed } = await prisma.raffle_draw_secrets.findUniqueOrThrow({ where: { raffle_id: raffle.id } });
  const tickets = (await prisma.raffle_entries.findMany({ where: { raffle_id: raffle.id } })).map((entry) => entry.ticket_number);
  const order = await selectWinningTickets(tickets, tickets.length, seed);
  for (const [index, ticket] of order.entries()) {
    await prisma.raffle_entries.updateMany({ where: { raffle_id: raffle.id, ticket_number: ticket }, data: { user_id: users[owners[index]].id } });
  }
  await executeRaffleDraw(raffle.id, SYSTEM_ACTOR, NOW);
  return { raffle, order, users };
}

/** Lo mismo que hace el navegador del visitante con los datos publicados */
async function verifyPublished(raffleId: string, change: { skippedTickets?: string[] } = {}) {
  const published = await prisma.raffles.findUniqueOrThrow({ where: { id: raffleId }, include: { raffle_entries: true } });
  const winners = await listWinners(raffleId);
  return verifyDraw({
    seed: published.draw_seed!, commitment: published.draw_commitment!, entriesHash: published.entries_hash!, algorithm: published.draw_algorithm!,
    ticketNumbers: published.raffle_entries.map((entry) => entry.ticket_number),
    winningTickets: winners.map((winner) => winner.raffle_entries!.ticket_number), drawOrders: winners.map((winner) => winner.draw_order!),
    skippedTickets: winners.flatMap((winner) => winner.skipped_tickets), ...change,
  });
}

const lose = (id: string) => forfeitPrize(id, { reason: 'declined', actor: SYSTEM_ACTOR, now: NOW });

/** El servidor de correo entregó todo lo que estaba en cola */
const deliverMail = () => prisma.email_outbox.updateMany({ where: { status: 'pending' }, data: { status: 'sent' } });

/** El plazo termina en `ms` después de un último aviso que sí llegó */
async function lapse(ms: number) {
  await processPrizeDeadlines(at(ms - DAY));
  await deliverMail();
  await processPrizeDeadlines(at(ms));
}

describe('suplentes', () => {
  it('sin respuesta en 7 días pasa al suplente con el orden siguiente y plazo nuevo', async () => {
    const { raffle, order, ownerOf } = await drawn({ winners: 2 });
    const [first, second] = await listWinners(raffle.id);
    await acceptPrize(second.id, { actor: SYSTEM_ACTOR, now: NOW });
    await processPrizeDeadlines(at(6 * DAY));
    await deliverMail();
    await processPrizeDeadlines(at(7 * DAY - 1000));
    expect(await listWinners(raffle.id)).toHaveLength(2);

    await Promise.all([processPrizeDeadlines(at(7 * DAY)), processPrizeDeadlines(at(7 * DAY))]);
    const winners = await listWinners(raffle.id);
    expect(winners).toHaveLength(3);
    expect(winners[0]).toMatchObject({ status: 'forfeited', forfeit_reason: 'no_response', forfeited_at: at(7 * DAY), raffle_entries: { is_winner: false } });
    expect(winners[2]).toMatchObject({
      user_id: ownerOf(order[2]), draw_order: 3, prize_position: 1, replaces_id: first.id, status: 'pending_contact', claim_deadline: at(14 * DAY),
      raffle_entries: { ticket_number: order[2], is_winner: true },
    });
    expect(await prisma.notifications.count({ where: { user_id: winners[2].user_id, type: 'prize' } })).toBe(1);
    expect(await prisma.notifications.count({ where: { user_id: first.user_id, dedupe_key: `prize-lost:${first.id}` } })).toBe(1);
  });

  it('una cuenta suspendida también puede ser suplente; sin boletos declara desierto y alerta', async () => {
    const admin = await createUser('admin');
    const { raffle, order, ownerOf } = await drawn({ people: 2 });
    await prisma.users.update({ where: { id: ownerOf(order[1]) }, data: { suspended_at: NOW } });
    await lapse(7 * DAY);
    expect((await listWinners(raffle.id)).map((winner) => winner.draw_order)).toEqual([1, 2]);
    expect(await prisma.notifications.count({ where: { user_id: admin.id } })).toBe(0);

    await lapse(14 * DAY);
    const winners = await listWinners(raffle.id);
    expect(winners.map((winner) => winner.status)).toEqual(['forfeited', 'forfeited']);
    expect(await prisma.notifications.count({ where: { user_id: admin.id, title: 'Premio desierto' } })).toBe(1);
    expect(await advanceRaffle(raffle.id, at(14 * DAY))).toBe('completed');
  });

  it('una lista alterada no produce suplentes y no detiene a los demás sorteos', async () => {
    const broken = await drawn();
    const healthy = await drawn();
    await prisma.raffle_entries.create({ data: { raffle_id: broken.raffle.id, user_id: (await createUser()).id, ticket_number: '999999', eligible: true } });
    await expect(lapse(7 * DAY)).rejects.toThrow(/cambiaron/);
    expect(await listWinners(broken.raffle.id)).toHaveLength(1);
    expect(await listWinners(healthy.raffle.id)).toHaveLength(2);
  });

  it('la verificación pública incluye a los suplentes por draw_order', async () => {
    const { raffle, order } = await drawn({ winners: 2 });
    await lapse(7 * DAY);
    const published = await prisma.raffles.findUniqueOrThrow({ where: { id: raffle.id } });
    const winners = await listWinners(raffle.id);
    const result = await verifyDraw({
      seed: published.draw_seed!, commitment: published.draw_commitment!, entriesHash: published.entries_hash!, ticketNumbers: order,
      winningTickets: winners.map((winner) => winner.raffle_entries!.ticket_number), drawOrders: winners.map((winner) => winner.draw_order!),
    });
    expect(winners.map((winner) => winner.draw_order)).toEqual([1, 2, 3, 4]);
    expect(result).toMatchObject({ commitmentMatches: true, entriesHashMatches: true, winnersMatch: true, skippedTickets: [] });
  });
});

describe('quien pierde un puesto queda excluido de ese premio', () => {
  it('salta todos sus boletos, los publica y el resultado se puede verificar', async () => {
    const { raffle, order, users } = await drawnFor(['ana', 'ana', 'ana', 'beto', 'ana', 'caro']);
    const [first] = await listWinners(raffle.id);
    await lose(first.id);
    const second = (await listWinners(raffle.id))[1];
    expect(second).toMatchObject({ user_id: users.beto.id, draw_order: 4, prize_position: 1, skipped_tickets: [order[1], order[2]] });
    expect(await verifyPublished(raffle.id)).toMatchObject({ winnersMatch: true, skippedTickets: [order[1], order[2]] });
    // Un salto sin explicar delata un cambio a mano
    expect((await verifyPublished(raffle.id, { skippedTickets: [order[1]] })).winnersMatch).toBe(false);

    // También recuerda a quien lo perdió antes
    await lose(second.id);
    expect((await listWinners(raffle.id))[2]).toMatchObject({ user_id: users.caro.id, draw_order: 6, skipped_tickets: [order[1], order[2], order[4]] });
    expect(await verifyPublished(raffle.id)).toMatchObject({ winnersMatch: true });
  });

  it('sus otros boletos siguen en juego por los demás puestos', async () => {
    const { raffle, order, users } = await drawnFor(['ana', 'beto', 'ana', 'caro'], { winners: 2 });
    const [first, second] = await listWinners(raffle.id);
    await lose(first.id);
    await lose(second.id);
    const winners = await listWinners(raffle.id);
    expect(winners.map((winner) => [winner.user_id, winner.prize_position, winner.draw_order])).toEqual([
      [users.ana.id, 1, 1], [users.beto.id, 2, 2], [users.ana.id, 2, 3], [users.caro.id, 1, 4],
    ]);
    expect(winners[3].skipped_tickets).toEqual([order[2]]);
    expect(await verifyPublished(raffle.id)).toMatchObject({ winnersMatch: true });
  });

  it('si solo quedan sus boletos, el premio queda desierto', async () => {
    const admin = await createUser('admin');
    const { raffle } = await drawnFor(['ana', 'ana', 'ana']);
    const [first] = await listWinners(raffle.id);
    expect(await lose(first.id)).toEqual({ replacementId: null });
    expect(await listWinners(raffle.id)).toHaveLength(1);
    expect(await prisma.notifications.count({ where: { user_id: admin.id, title: 'Premio desierto' } })).toBe(1);
    expect(await advanceRaffle(raffle.id, NOW)).toBe('completed');
  });

  it('un sorteo publicado antes conserva sus reglas', async () => {
    const { raffle, users } = await drawnFor(['ana', 'ana', 'beto'], { algorithm: null });
    const [first] = await listWinners(raffle.id);
    await lose(first.id);
    expect((await listWinners(raffle.id))[1]).toMatchObject({ user_id: users.ana.id, draw_order: 2, skipped_tickets: [] });
    expect((await prisma.raffles.findUniqueOrThrow({ where: { id: raffle.id } })).draw_algorithm).toBe('sha256-v1');
    expect(await verifyPublished(raffle.id)).toMatchObject({ winnersMatch: true });
  });
});

describe('aceptación', () => {
  it('aceptar en el último instante: un solo titular', async () => {
    const outcomes = new Set<string>();
    for (let i = 0; i < 20; i += 1) {
      const { raffle } = await drawn({ people: 3 });
      const [winner] = await listWinners(raffle.id);
      const deadline = winner.claim_deadline!;
      await processPrizeDeadlines(new Date(deadline.getTime() - DAY));
      await deliverMail();
      const accept = () => acceptPrize(winner.id, { userId: winner.user_id, actor: SYSTEM_ACTOR, now: deadline }).then(() => 'accepted', () => 'late');
      const [accepted] = i % 2
        ? await Promise.all([accept(), processPrizeDeadlines(deadline)])
        : (await Promise.all([processPrizeDeadlines(deadline), accept()])).reverse();
      const open = (await listWinners(raffle.id)).filter((row) => row.status !== 'forfeited');
      expect(open).toHaveLength(1);
      expect(open[0].id === winner.id).toBe(accepted === 'accepted');
      outcomes.add(accepted as string);
    }
    expect(outcomes.size).toBeGreaterThan(0);
  });

  it('aceptar detiene el plazo; solo se entrega un premio aceptado', async () => {
    const { raffle } = await drawn();
    const [winner] = await listWinners(raffle.id);
    const staff = await createUser('staff');
    actAs(staff);
    expect((await registerContact(winner.id, 'spoke', null)).error).toBeNull();
    expect((await markWinnerDelivered(winner.id, null, null)).error).toMatch(/acept/);
    actAs({ id: winner.user_id, role: 'participant' });
    expect((await acceptMyPrize(winner.id)).success).toBe(true);
    expect((await acceptMyPrize(winner.id)).success).toBe(false);
    await processPrizeDeadlines(at(30 * DAY));
    actAs(staff);
    // Registrar otra llamada no borra la aceptación
    expect((await registerContact(winner.id, 'spoke', 'Segunda llamada')).error).toBeNull();
    expect((await listWinners(raffle.id))[0]).toMatchObject({ status: 'accepted', contact_attempts: 2 });
    expect((await markWinnerDelivered(winner.id, null, null)).error).toBeNull();
    expect((await listWinners(raffle.id)).map((row) => row.status)).toEqual(['prize_delivered']);
  });

  it('con la cuenta suspendida se puede aceptar o rechazar el propio premio', async () => {
    const { raffle } = await drawn({ winners: 2 });
    const [first, second] = await listWinners(raffle.id);
    await prisma.users.updateMany({ data: { suspended_at: NOW } });
    actAs({ id: first.user_id, role: 'participant' });
    expect((await acceptMyPrize(second.id)).success).toBe(false);
    expect((await acceptMyPrize(first.id)).success).toBe(true);
    actAs({ id: second.user_id, role: 'participant' });
    expect((await declineMyPrize(second.id)).success).toBe(true);
  });

  it('nadie acepta ni rechaza el premio de otro', async () => {
    const { raffle } = await drawn();
    const [winner] = await listWinners(raffle.id);
    for (const user of [await createUser(), await createUser('admin'), null]) {
      actAs(user);
      expect((await acceptMyPrize(winner.id)).success).toBe(false);
      expect((await declineMyPrize(winner.id)).success).toBe(false);
    }
    expect((await listWinners(raffle.id))[0].status).toBe('pending_contact');
  });

  it('renunciar pasa el puesto de inmediato', async () => {
    const { raffle } = await drawn();
    const [winner] = await listWinners(raffle.id);
    actAs({ id: winner.user_id, role: 'participant' });
    expect((await declineMyPrize(winner.id)).success).toBe(true);
    expect((await listWinners(raffle.id)).map((row) => [row.status, row.forfeit_reason])).toEqual([['forfeited', 'declined'], ['pending_contact', null]]);
  });

  it('el equipo registra la aceptación con nota; solo un admin que no participa descalifica con motivo', async () => {
    const { raffle, ownerOf, order } = await drawn({ winners: 2 });
    const [first, second] = await listWinners(raffle.id);
    const staff = await createUser('staff');
    const admin = await createUser('admin');
    actAs(staff);
    expect((await registerAcceptance(first.id, '')).success).toBe(false);
    expect((await registerAcceptance(first.id, 'Aceptó por teléfono')).success).toBe(true);
    expect((await disqualifyWinner(second.id, 'Usó la cédula de otra persona')).success).toBe(false);
    actAs(admin);
    expect((await disqualifyWinner(second.id, 'corto')).success).toBe(false);
    await prisma.profiles.update({ where: { id: ownerOf(order[4]) }, data: { role: 'admin' } });
    actAs({ id: ownerOf(order[4]), role: 'admin' });
    expect((await disqualifyWinner(second.id, 'Usó la cédula de otra persona')).error).toMatch(/participas/);
    actAs(admin);
    expect((await disqualifyWinner(second.id, 'Usó la cédula de otra persona')).success).toBe(true);
    expect((await listWinners(raffle.id)).map((row) => row.status)).toEqual(['accepted', 'forfeited', 'pending_contact']);
    expect(await prisma.audit_logs.count({ where: { action: 'winner.forfeit', actor_id: admin.id } })).toBe(1);
  });
});

describe('contacto', () => {
  it('llamar sin éxito cuenta el intento, pero no como contacto', async () => {
    const { raffle } = await drawn();
    const [winner] = await listWinners(raffle.id);
    const staff = await createUser('staff');
    actAs(staff);
    expect((await registerContact(winner.id, 'no_answer', 'Volver a llamar mañana')).error).toBeNull();
    expect((await registerContact(winner.id, 'wrong_number', null)).error).toBeNull();
    expect((await listWinners(raffle.id))[0]).toMatchObject({ status: 'pending_contact', contacted_at: null, contact_attempts: 2 });
    expect((await registerContact(winner.id, 'spoke', null)).error).toBeNull();
    expect((await registerContact(winner.id, 'no_answer', null)).error).toBeNull();
    expect((await listWinners(raffle.id))[0]).toMatchObject({ status: 'contacted', contact_attempts: 4 });
    const log = await prisma.winner_contacts.findMany({ where: { winner_id: winner.id }, orderBy: { created_at: 'asc' } });
    expect(log.map((row) => [row.result, row.note, row.actor_id])).toEqual([
      ['no_answer', 'Volver a llamar mañana', staff.id], ['wrong_number', null, staff.id], ['spoke', null, staff.id], ['no_answer', null, staff.id],
    ]);
    expect((await registerContact(winner.id, 'otro' as never, null)).error).toMatch(/resultado/);
  });

  it('si no contestó, el plazo se sigue ampliando y nadie pierde el premio', async () => {
    const { raffle } = await drawn();
    const [winner] = await listWinners(raffle.id);
    actAs(await createUser('staff'));
    await registerContact(winner.id, 'no_answer', null);
    for (const day of [6, 7, 8, 9]) await processPrizeDeadlines(at(day * DAY));
    expect((await listWinners(raffle.id)).map((row) => row.status)).toEqual(['pending_contact']);
  });

  it('nadie del equipo gestiona su propio premio', async () => {
    const { raffle } = await drawn();
    const [winner] = await listWinners(raffle.id);
    await prisma.profiles.update({ where: { id: winner.user_id }, data: { role: 'staff' } });
    const own = { id: winner.user_id, role: 'staff' };
    const refused = /tu premio/;
    actAs(own);
    expect((await registerContact(winner.id, 'spoke', null)).error).toMatch(refused);
    expect((await registerAcceptance(winner.id, 'Me lo acepto yo')).error).toMatch(refused);
    // Como cualquier ganador, lo acepta desde su cuenta
    expect((await acceptMyPrize(winner.id)).success).toBe(true);
    expect((await markWinnerDelivered(winner.id, null, null)).error).toMatch(refused);
    actAs(await createUser('staff'));
    expect((await markWinnerDelivered(winner.id, null, null)).error).toBeNull();
    actAs(own);
    expect((await setWinnerTestimonial(winner.id, 'Muy bueno')).error).toMatch(refused);
  });
});

describe('plazos', () => {
  it('recordatorios a mitad del plazo y 24 h antes, una vez cada uno', async () => {
    const { raffle } = await drawn();
    const [winner] = await listWinners(raffle.id);
    const reminders = async (ms: number) => {
      await processPrizeDeadlines(at(ms));
      await processPrizeDeadlines(at(ms + 60_000));
      return prisma.notifications.count({ where: { user_id: winner.user_id, dedupe_key: { startsWith: 'prize-reminder' } } });
    };
    expect(await reminders(3 * DAY)).toBe(0);
    expect(await reminders(3.5 * DAY)).toBe(1);
    expect(await reminders(5 * DAY)).toBe(1);
    expect(await reminders(6 * DAY)).toBe(2);
    expect(await reminders(6.9 * DAY)).toBe(2);
  });

  it('si el sistema estuvo detenido, nadie pierde el premio sin un último aviso de 24 horas', async () => {
    const { raffle } = await drawn();
    const [winner] = await listWinners(raffle.id);
    await deliverMail();
    await processPrizeDeadlines(at(8 * DAY));
    expect(await listWinners(raffle.id)).toHaveLength(1);
    expect((await listWinners(raffle.id))[0]).toMatchObject({ status: 'pending_contact', claim_deadline: at(9 * DAY) });
    expect(await prisma.notifications.count({ where: { user_id: winner.user_id, title: 'Último día para aceptar tu premio' } })).toBe(1);
    await processPrizeDeadlines(at(9 * DAY - 1000));
    expect(await listWinners(raffle.id)).toHaveLength(1);
    await processPrizeDeadlines(at(9 * DAY));
    expect((await listWinners(raffle.id)).map((row) => row.status)).toEqual(['forfeited', 'pending_contact']);
  });

  it('si ningún correo llegó, el plazo se amplía y el equipo debe contactar al ganador', async () => {
    const staff = await createUser('staff');
    const { raffle } = await drawn();
    const [winner] = await listWinners(raffle.id);
    for (const day of [6, 7, 8, 9]) await processPrizeDeadlines(at(day * DAY));
    expect((await listWinners(raffle.id)).map((row) => row.status)).toEqual(['pending_contact']);
    expect(await prisma.notifications.count({ where: { user_id: staff.id, dedupe_key: `prize-unreached:${winner.id}` } })).toBe(1);
    actAs(staff);
    await registerContact(winner.id, 'spoke', 'Hablamos por teléfono');
    await processPrizeDeadlines(at(10 * DAY));
    expect((await listWinners(raffle.id)).map((row) => row.status)).toEqual(['forfeited', 'pending_contact']);
  });

  it('una pausa no consume el plazo del ganador', async () => {
    const { raffle } = await drawn();
    actAs(await createUser('admin'));
    await pauseRaffle(raffle.id, 'Revisamos un reclamo');
    await processPrizeDeadlines(at(8 * DAY));
    expect(await listWinners(raffle.id)).toHaveLength(1);
    // La pausa empezó hace dos días
    await prisma.raffles.update({ where: { id: raffle.id }, data: { automation_paused_at: new Date(Date.now() - 2 * DAY) } });
    await resumeRaffle(raffle.id);
    const [winner] = await listWinners(raffle.id);
    expect(Math.abs(winner.claim_deadline!.getTime() - at(9 * DAY).getTime())).toBeLessThan(60_000);
  });

  it('el sorteo se completa cuando todos los puestos están entregados o desiertos', async () => {
    const { raffle } = await drawn({ people: 2, winners: 2 });
    const [first, second] = await listWinners(raffle.id);
    await acceptPrize(first.id, { actor: SYSTEM_ACTOR, now: NOW });
    expect(await advanceRaffle(raffle.id, NOW)).toBe('none');
    actAs(await createUser('staff'));
    await markWinnerDelivered(first.id, null, null);
    expect(await advanceRaffle(raffle.id, NOW)).toBe('none');
    expect(await forfeitPrize(second.id, { reason: 'declined', actor: SYSTEM_ACTOR, now: NOW })).toEqual({ replacementId: null });
    await advanceAllRaffles(NOW);
    expect((await prisma.raffles.findUniqueOrThrow({ where: { id: raffle.id } })).status).toBe('completed');
  });

  it('ganadores anteriores sin plazo no se pierden', async () => {
    const { raffle } = await drawn();
    await prisma.winners.updateMany({ data: { claim_deadline: null } });
    await processPrizeDeadlines(at(400 * DAY));
    const [winner] = await listWinners(raffle.id);
    expect(winner.status).toBe('pending_contact');
    await acceptPrize(winner.id, { actor: SYSTEM_ACTOR, now: at(400 * DAY) });
    expect((await listWinners(raffle.id))[0].status).toBe('accepted');
  });
});
