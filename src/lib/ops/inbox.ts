import 'server-only';

import { moneyProblemHref, type MoneyProblem } from './money-check';
import { can, type Permission } from '../auth/roles';
import { prisma } from '../db';
import { formatDateTime, formatPrice } from '../format';
import { getOutboxStatus } from '../mail-outbox';
import { goalPercent } from '../raffle/goal';
import { raffleSales } from '../raffle/sales';
import { MANUAL_DRAW_DELAY_MS } from '../raffle/raffle-algorithm';
import { AWAITING_STATUSES } from '../raffle/winners';
import { encryptionReady } from '../refunds/crypto';
import { TEAM_STAGE } from '../refunds/service';
import { getRaffleSettings } from '../settings';
import { runsOnVisits } from '../../worker/on-demand';

export type InboxLevel = 'urgent' | 'today' | 'later';
export type InboxItem = { id: string; level: InboxLevel; title: string; detail: string; since: string | null; href: string; action: string };
export type Upcoming = { id: string; at: string; text: string; href: string };
export type SystemHealth = { ok: boolean; checks: Array<{ id: 'worker' | 'mail' | 'encryption'; ok: boolean; text: string; href: string | null }> };
export type InboxData = { items: InboxItem[]; total: number; upcoming: Upcoming[]; health: SystemHealth };

type Viewer = { id: string; role: string };

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Sin latido durante este tiempo, el proceso automático se considera detenido */
const WORKER_STALE_MS = 3 * 60_000;
/** En Vercel corre cada 30 minutos con hasta 15 de margen: se avisa si faltaron dos revisiones seguidas */
const SCHEDULE_STALE_MS = 90 * 60_000;
const DRAFT_DAYS = 7;
const GOAL_HOURS = 48;
const GOAL_LOW_PERCENT = 50;
const UPCOMING = 5;
const LEVELS: InboxLevel[] = ['urgent', 'today', 'later'];

/** Pendientes concretos que esta persona puede resolver, más lo que hará el sistema y su estado */
export async function loadInbox(user: Viewer, now: Date): Promise<InboxData> {
  if (!can(user.role, 'staff_panel.access')) return { items: [], total: 0, upcoming: [], health: { ok: true, checks: [] } };

  const allowed = (permission: Permission) => can(user.role, permission);
  const links = linksFor(user.role);
  const [health, ...groups] = await Promise.all([
    loadHealth(user.role, now),
    allowed('payments.review') ? paymentItems(user, now, links) : [],
    allowed('winners.manage') ? winnerItems(user, links) : [],
    allowed('raffles.manage') ? raffleItems(now, links) : [],
    allowed('refunds.manage') ? refundItems() : [],
    allowed('reports.view') ? moneyItems() : [],
    allowed('refunds.manage') ? adjustmentItems(user) : [],
    allowed('settings.manage') ? mailItems() : [],
  ]);
  const items = groups.flat();
  const worker = health.checks.find((check) => check.id === 'worker')!;
  if (!worker.ok) {
    items.push({
      id: 'worker', level: 'urgent', title: 'El proceso automático está detenido',
      detail: runsOnVisits() ? 'Lleva más de 90 minutos sin revisar los sorteos. Si sigue así en unos minutos, mira en Vercel la sección Observability → Schedules.' : 'Los sorteos no avanzan ni salen correos hasta iniciarlo en el servidor (npm run worker).',
      since: null, href: worker.href ?? links.home, action: 'Ver estado',
    });
  }
  // Lo que no tiene fecha afecta a todo: va primero dentro de su nivel
  items.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || (a.since ?? '').localeCompare(b.since ?? '') || a.id.localeCompare(b.id));
  return { items, total: items.length, upcoming: await loadUpcoming(now, links), health };
}

type Links = ReturnType<typeof linksFor>;

function linksFor(role: string) {
  const admin = can(role, 'admin_panel.access');
  const home = admin ? '/administrador' : '/staff';
  const payments = admin ? '/administrador/dinero/pagos' : '/staff/pagos';
  const winners = admin ? '/administrador/personas/ganadores' : '/staff/ganadores';
  return {
    home,
    raffle: (id: string) => `${home}/sorteos/${id}`,
    payment: (id: string, raffleId: string | null) => `${payments}?${raffleId ? `sorteo=${raffleId}&` : ''}pago=${id}`,
    winner: (id: string) => `${winners}?ganador=${id}`,
  };
}

async function paymentItems(user: Viewer, now: Date, links: Links): Promise<InboxItem[]> {
  const pending = await prisma.payment_transactions.findMany({
    where: { status: 'pending' },
    orderBy: { created_at: 'asc' },
    select: { id: true, user_id: true, created_at: true, transaction_type: true, raffles: { select: { id: true, title: true, status: true, end_date: true, review_hours: true, automation_paused_at: true } } },
  });
  if (pending.length === 0) return [];
  const settings = await getRaffleSettings();

  const groups = new Map<string, typeof pending>();
  for (const payment of pending) {
    const key = payment.raffles?.id ?? (payment.transaction_type === 'balance_topup' ? 'topups' : 'plans');
    groups.set(key, [...(groups.get(key) ?? []), payment]);
  }

  return Array.from(groups).flatMap(([key, payments]): InboxItem[] => {
    const raffle = payments[0].raffles;
    // Nadie puede revisar su propio pago
    const mine = payments.filter((payment) => payment.user_id !== user.id);
    const target = mine[0] ?? payments[0];
    const href = links.payment(target.id, raffle?.id ?? null);
    const deadline = raffle?.end_date ? raffle.end_date.getTime() + (raffle.review_hours ?? settings.reviewHours) * HOUR_MS : null;

    if (raffle?.status === 'verifying' && !raffle.automation_paused_at && deadline !== null && deadline <= now.getTime()) {
      return [{
        id: `review-late:${key}`, level: 'urgent',
        title: `${count(payments.length, 'pago detiene', 'pagos detienen')} el sorteo "${raffle.title}"`,
        detail: mine.length === 0 ? 'El plazo de revisión terminó. El pago es tuyo: debe revisarlo otra persona del equipo.' : 'El plazo de revisión terminó y el sorteo no puede continuar.',
        since: new Date(deadline).toISOString(), href, action: 'Revisar',
      }];
    }
    if (mine.length === 0) return [];
    return [{
      id: `payments:${key}`, level: 'today',
      title: `${count(mine.length, 'pago', 'pagos')} de ${raffle ? `"${raffle.title}"` : key === 'topups' ? 'recargas de saldo' : 'planes'}`,
      detail: 'Compara el comprobante con el estado de cuenta.',
      since: mine[0].created_at.toISOString(), href, action: 'Revisar',
    }];
  });
}

async function winnerItems(user: Viewer, links: Links): Promise<InboxItem[]> {
  const winners = await prisma.winners.findMany({
    // Nadie gestiona su propio premio
    where: { status: { in: [...AWAITING_STATUSES, 'accepted'] }, user_id: { not: user.id } },
    select: { id: true, status: true, contact_attempts: true, claim_deadline: true, created_at: true, accepted_at: true, profiles: { select: { full_name: true } }, raffles: { select: { title: true } } },
  });
  if (winners.length === 0) return [];
  const alerts = await prisma.notifications.findMany({
    where: { dedupe_key: { in: winners.filter((winner) => winner.status === 'pending_contact').map((winner) => `prize-unreached:${winner.id}`) } },
    distinct: ['dedupe_key'],
    select: { dedupe_key: true },
  });
  const unreached = new Set(alerts.map((alert) => alert.dedupe_key));

  return winners.map((winner): InboxItem => {
    const name = winner.profiles.full_name;
    const raffle = `"${winner.raffles.title}"`;
    const base = { href: links.winner(winner.id), since: (winner.accepted_at ?? winner.created_at).toISOString() };
    if (winner.status === 'accepted') return { ...base, id: `deliver:${winner.id}`, level: 'today', title: `Entregar el premio a ${name}`, detail: `${raffle}: ya aceptó. Coordina la entrega.`, action: 'Coordinar' };
    if (winner.status === 'contacted') {
      return { ...base, id: `waiting:${winner.id}`, level: 'later', title: `Falta que ${name} acepte el premio`, detail: `${raffle}: ya hablaron con la persona.${winner.claim_deadline ? ` Tiene hasta el ${formatDateTime(winner.claim_deadline)}.` : ''}`, action: 'Ver' };
    }
    if (unreached.has(`prize-unreached:${winner.id}`)) {
      return { ...base, id: `unreached:${winner.id}`, level: 'urgent', title: `Ningún aviso le llegó a ${name}`, detail: `Ganó ${raffle}. Llámale y registra el contacto: su plazo se amplía cada día.`, action: 'Contactar' };
    }
    return { ...base, id: `contact:${winner.id}`, level: 'today', title: `Contactar a ${name}`, detail: winner.contact_attempts > 0 ? `Ganó ${raffle} y no ha respondido (${count(winner.contact_attempts, 'intento', 'intentos')}). Vuelve a intentarlo.` : `Ganó ${raffle} y todavía no acepta el premio.`, action: 'Contactar' };
  });
}

async function raffleItems(now: Date, links: Links): Promise<InboxItem[]> {
  const raffles = await prisma.raffles.findMany({
    where: {
      OR: [
        { automation_paused_at: { not: null }, status: { in: ['active', 'verifying', 'closed', 'drawn'] } },
        { automation_paused_at: null, status: 'closed', draw_date: { lte: new Date(now.getTime() - MANUAL_DRAW_DELAY_MS) } },
        { status: 'draft', updated_at: { lte: new Date(now.getTime() - DRAFT_DAYS * DAY_MS) } },
        { automation_paused_at: null, status: 'active', entry_mode: { not: 'subscribers_only' }, min_tickets: { gt: 0 }, end_date: { gt: now, lte: new Date(now.getTime() + GOAL_HOURS * HOUR_MS) } },
      ],
    },
    select: { id: true, title: true, status: true, draw_date: true, end_date: true, updated_at: true, min_tickets: true, min_amount_cents: true, automation_paused_at: true, pause_reason: true },
  });
  const pausedIds = raffles.filter((raffle) => raffle.automation_paused_at).map((raffle) => raffle.id);
  const pauses = pausedIds.length === 0 ? [] : await prisma.audit_logs.findMany({
    where: { entity_type: 'raffle', entity_id: { in: pausedIds }, action: 'raffle.pause' },
    orderBy: { created_at: 'asc' },
    select: { entity_id: true, actor_role: true },
  });
  // La última pausa la hizo el sistema: detectó un problema de integridad
  const pausedBy = new Map(pauses.map((pause) => [pause.entity_id, pause.actor_role]));

  const items = await Promise.all(raffles.map(async (raffle): Promise<InboxItem | null> => {
    const href = links.raffle(raffle.id);
    const name = `"${raffle.title}"`;
    if (raffle.automation_paused_at) {
      const since = raffle.automation_paused_at.toISOString();
      const detail = raffle.pause_reason ?? 'No avanza hasta que lo reanudes.';
      return pausedBy.get(raffle.id) === 'system'
        ? { id: `integrity:${raffle.id}`, level: 'urgent', title: `${name} se detuvo por seguridad`, detail, since, href, action: 'Ver el sorteo' }
        : { id: `paused:${raffle.id}`, level: 'today', title: `${name} está en pausa`, detail, since, href, action: 'Ver el sorteo' };
    }
    if (raffle.status === 'closed') {
      return { id: `draw-late:${raffle.id}`, level: 'urgent', title: `${name} no se sorteó a su hora`, detail: 'Puedes ejecutarlo desde su ficha.', since: raffle.draw_date!.toISOString(), href, action: 'Ver el sorteo' };
    }
    if (raffle.status === 'draft') {
      return { id: `draft-old:${raffle.id}`, level: 'later', title: `${name} sigue en borrador`, detail: 'Publícalo o elimínalo si ya no lo necesitas.', since: raffle.updated_at.toISOString(), href, action: 'Continuar' };
    }
    const percent = goalPercent((await raffleSales(prisma, [raffle.id])).get(raffle.id)!, raffle) ?? 100;
    if (percent >= GOAL_LOW_PERCENT) return null;
    return { id: `goal-low:${raffle.id}`, level: 'later', title: `${name} va lejos de la meta`, detail: `Lleva el ${percent} % y la venta cierra en menos de ${GOAL_HOURS} horas.`, since: null, href, action: 'Ver el sorteo' };
  }));
  return items.filter((item) => item !== null);
}

async function refundItems(): Promise<InboxItem[]> {
  const refunds = await prisma.refunds.findMany({
    where: { status: { in: ['requested', 'ready'] } },
    select: { id: true, transaction_id: true, status: true, amount: true, currency: true, created_at: true, ready_at: true, reminders_sent: true, profiles: { select: { full_name: true } }, raffles: { select: { title: true } } },
  });
  if (refunds.length === 0) return [];
  const items = refunds.flatMap((refund): InboxItem[] => {
    const amount = formatPrice(refund.amount, refund.currency);
    const detail = `${refund.profiles.full_name}${refund.raffles ? ` · "${refund.raffles.title}"` : ''}`;
    const href = `/administrador/dinero/devoluciones?devolucion=${refund.id}`;
    if (refund.status === 'ready') return [{ id: `refund:${refund.id}`, level: 'today', title: `${refund.transaction_id ? 'Devolver' : 'Pagar un retiro de saldo de'} ${amount}`, detail, since: (refund.ready_at ?? refund.created_at).toISOString(), href, action: 'Pagar' }];
    if (refund.reminders_sent < TEAM_STAGE) return [];
    return [{ id: `refund-stuck:${refund.id}`, level: 'later', title: `Falta la cuenta para devolver ${amount}`, detail: `${detail}. No responde a los recordatorios.`, since: refund.created_at.toISOString(), href, action: 'Contactar' }];
  });
  if (!encryptionReady()) {
    items.push({
      id: 'refund-key', level: 'urgent', title: 'Falta la clave para guardar cuentas bancarias',
      detail: 'Sin DATA_ENCRYPTION_KEY en el servidor no se pueden gestionar devoluciones.', since: null, href: '/administrador/dinero/devoluciones', action: 'Ver devoluciones',
    });
  }
  return items;
}

/** Ajustes de saldo que esta persona puede aprobar: ni los que pidió ni los suyos */
async function adjustmentItems(user: Viewer): Promise<InboxItem[]> {
  const pending = await prisma.balance_adjustments.findMany({
    where: { status: 'pending', requested_by: { not: user.id }, user_id: { not: user.id } }, orderBy: { created_at: 'asc' },
    select: { id: true, cents: true, created_at: true, profiles: { select: { full_name: true } }, requester: { select: { full_name: true } } },
  });
  return pending.map((row) => ({
    id: `balance-adjustment:${row.id}`, level: 'today', title: `Decidir un ajuste de saldo de ${formatPrice(row.cents / 100)}`, detail: `Para ${row.profiles.full_name}. Lo pidió ${row.requester.full_name}.`,
    since: row.created_at.toISOString(), href: '/administrador/dinero/saldos', action: 'Decidir',
  }));
}

/** Lo que encontró la última comprobación diaria. Al corregirlo desaparece en la siguiente. */
async function moneyItems(): Promise<InboxItem[]> {
  const status = await prisma.worker_status.findUnique({ where: { id: 'main' }, select: { money_checked_at: true, money_problems: true } });
  const problems = (status?.money_problems ?? []) as MoneyProblem[];
  if (problems.length === 0) return [];
  return [{
    id: 'money-check', level: 'urgent', title: problems[0].paymentId ? count(problems.length, 'pago no cuadra', 'pagos no cuadran') : 'Hay un saldo que no cuadra', detail: `${problems[0].text}.`,
    since: status!.money_checked_at?.toISOString() ?? null, href: moneyProblemHref(problems[0]), action: 'Revisar',
  }];
}

async function mailItems(): Promise<InboxItem[]> {
  const outbox = await getOutboxStatus();
  const href = '/administrador/ajustes/correo';
  const items: InboxItem[] = [];
  if (outbox.failed) items.push({ id: 'mail-failed', level: 'urgent', title: count(outbox.failed, 'correo no se pudo enviar', 'correos no se pudieron enviar'), detail: 'Reinténtalos o descártalos.', since: null, href, action: 'Revisar' });
  if (!outbox.configured) items.push({ id: 'mail-config', level: 'later', title: 'Falta configurar el correo', detail: `${count(outbox.pending, 'correo en espera', 'correos en espera')}. Los avisos solo se ven dentro de la app.`, since: null, href, action: 'Ver cómo' });
  return items;
}

async function loadHealth(role: string, now: Date): Promise<SystemHealth> {
  const full = can(role, 'settings.manage');
  const [worker, outbox] = await Promise.all([prisma.worker_status.findUnique({ where: { id: 'main' } }), full ? getOutboxStatus() : null]);
  const running = Boolean(worker) && now.getTime() - worker!.heartbeat_at.getTime() <= (runsOnVisits() ? SCHEDULE_STALE_MS : WORKER_STALE_MS);
  const checks: SystemHealth['checks'] = [
    { id: 'worker', ok: running, text: running ? (runsOnVisits() ? 'El proceso automático funciona: revisa los sorteos cada 30 minutos y con las visitas al sitio.' : 'El proceso automático funciona.') : 'El proceso automático está detenido.', href: full ? '/administrador#estado' : null },
  ];
  if (outbox) {
    const mailOk = outbox.configured && outbox.failed === 0;
    checks.push({ id: 'mail', ok: mailOk, text: mailOk ? 'El correo está configurado y sin fallos.' : outbox.configured ? `${count(outbox.failed, 'correo falló', 'correos fallaron')}.` : 'Falta configurar el correo.', href: '/administrador/ajustes/correo' });
    checks.push({ id: 'encryption', ok: encryptionReady(), text: encryptionReady() ? 'Las cuentas bancarias se guardan cifradas.' : 'Falta la clave de cifrado para recibir cuentas de devolución.', href: null });
  }
  return { ok: checks.every((check) => check.ok), checks };
}

async function loadUpcoming(now: Date, links: Links): Promise<Upcoming[]> {
  const select = { id: true, title: true, end_date: true, draw_date: true } as const;
  const [closing, drawing, claims] = await Promise.all([
    prisma.raffles.findMany({ where: { status: 'active', automation_paused_at: null, end_date: { gt: now } }, orderBy: { end_date: 'asc' }, take: UPCOMING, select }),
    prisma.raffles.findMany({ where: { status: 'closed', automation_paused_at: null, draw_date: { gt: now } }, orderBy: { draw_date: 'asc' }, take: UPCOMING, select }),
    prisma.winners.findMany({
      where: { status: { in: AWAITING_STATUSES }, claim_deadline: { gt: now }, raffles: { status: 'drawn', automation_paused_at: null } },
      orderBy: { claim_deadline: 'asc' }, take: UPCOMING, select: { id: true, claim_deadline: true, raffles: { select } },
    }),
  ]);
  return [
    ...closing.map((raffle) => ({ id: `close:${raffle.id}`, at: raffle.end_date!.toISOString(), text: `Cierra la venta de "${raffle.title}"`, href: links.raffle(raffle.id) })),
    ...drawing.map((raffle) => ({ id: `draw:${raffle.id}`, at: raffle.draw_date!.toISOString(), text: `Sortea "${raffle.title}"`, href: links.raffle(raffle.id) })),
    ...claims.map((winner) => ({ id: `claim:${winner.id}`, at: winner.claim_deadline!.toISOString(), text: `Vence el plazo para aceptar el premio de "${winner.raffles.title}"`, href: links.winner(winner.id) })),
  ].sort((a, b) => a.at.localeCompare(b.at)).slice(0, UPCOMING);
}

function count(value: number, one: string, many: string) {
  return `${value} ${value === 1 ? one : many}`;
}
