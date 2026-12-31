import 'server-only';

import { Prisma } from '@prisma/client';
import { can } from '../auth/roles';
import { prisma, toPlain } from '../db';
import { describeAudit } from '../ops/history';
import { CANCELABLE_STATUSES } from '../raffle/cancel';
import { featuredRaffles, type FeaturedRaffle } from '../raffle/featured';
import { closingOutcome, goalPercent, type RaffleSales } from '../raffle/goal';
import { fromCents, toCents } from '../payments/money';
import { sumReceived } from '../payments/totals';
import { raffleSales } from '../raffle/sales';
import { raffleStage, type StageInfo } from '../raffle/stage';
import { getRaffleSettings } from '../settings';
import { isUuid, pageRange, searchTerm, type Page } from './page';

export type RaffleTab = 'resumen' | 'pagos' | 'boletos' | 'ganadores' | 'devoluciones' | 'historial';
export type RaffleAction = 'edit' | 'publish' | 'duplicate' | 'pause' | 'resume' | 'draft' | 'cancel' | 'delete';

export type RaffleHeader = {
  id: string;
  title: string;
  prize: string;
  status: string;
  imageUrl: string | null;
  category: string | null;
  stage: StageInfo;
  dates: { end_date: string | null; draw_date: string | null; pausedAt: string | null };
  tabs: Array<{ key: RaffleTab; label: string; count?: number }>;
  actions: RaffleAction[];
  /** Destacados que dejarán su lugar si este borrador se publica */
  replacesFeatured: FeaturedRaffle[];
};

const PAUSABLE_STATUSES = [...CANCELABLE_STATUSES, 'drawn'];

/** Acciones que el servidor aceptaría ahora mismo; las demás no se muestran */
function raffleActions(raffle: { status: string; automation_paused_at: Date | null }, untouched: boolean): RaffleAction[] {
  const { status } = raffle;
  const actions: RaffleAction[] = status === 'canceled' ? [] : ['edit'];
  if (status === 'draft') actions.push('publish');
  actions.push('duplicate');
  if (PAUSABLE_STATUSES.includes(status)) actions.push(raffle.automation_paused_at ? 'resume' : 'pause');
  if (status === 'active' && untouched) actions.push('draft');
  if (CANCELABLE_STATUSES.includes(status)) actions.push('cancel');
  if (status === 'draft' && untouched) actions.push('delete');
  return actions;
}

/** El staff no ve borradores: todavía no son asunto suyo */
const canOpen = (role: string, status: string) => can(role, 'raffles.view_all') && (status !== 'draft' || can(role, 'raffles.manage'));

export async function loadRaffleHeader(id: string, role: string, now: Date): Promise<RaffleHeader | null> {
  if (!isUuid(id) || !can(role, 'raffles.view_all')) return null;
  const raffle = await prisma.raffles.findUnique({
    where: { id },
    select: {
      id: true, title: true, prize_description: true, prize_category: true, image_url: true, status: true, end_date: true, draw_date: true, is_trending: true,
      automation_paused_at: true, pause_reason: true, postponed_count: true, cancel_reason: true,
      winners: { where: { status: { not: 'forfeited' } }, select: { status: true, claim_deadline: true } },
      _count: { select: { raffle_entries: true, refunds: true, winners: true } },
    },
  });
  if (!raffle || !canOpen(role, raffle.status)) return null;

  const payments = await prisma.payment_transactions.groupBy({ by: ['status'], where: { raffle_id: id }, _count: true });
  const countOf = (...statuses: string[]) => payments.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + row._count, 0);
  const pending = countOf('pending');
  const untouched = raffle._count.raffle_entries === 0 && countOf('awaiting', 'pending', 'approved', 'completed') === 0;

  const tabs: RaffleHeader['tabs'] = [{ key: 'resumen', label: 'Resumen' }];
  if (can(role, 'payments.review')) tabs.push({ key: 'pagos', label: 'Pagos', ...(pending > 0 ? { count: pending } : {}) });
  tabs.push({ key: 'boletos', label: 'Boletos', count: raffle._count.raffle_entries });
  if (can(role, 'winners.manage')) tabs.push({ key: 'ganadores', label: 'Ganadores', ...(raffle._count.winners > 0 ? { count: raffle._count.winners } : {}) });
  if (can(role, 'refunds.manage') && raffle._count.refunds > 0) tabs.push({ key: 'devoluciones', label: 'Devoluciones', count: raffle._count.refunds });
  if (can(role, 'audit.view')) tabs.push({ key: 'historial', label: 'Historial' });

  return {
    id: raffle.id, title: raffle.title, prize: raffle.prize_description, status: raffle.status, imageUrl: raffle.image_url, category: raffle.prize_category,
    stage: raffleStage({
      status: raffle.status, endDate: raffle.end_date, drawDate: raffle.draw_date, pausedAt: raffle.automation_paused_at, pauseReason: raffle.pause_reason,
      postponedCount: raffle.postponed_count, cancelReason: raffle.cancel_reason, pendingPayments: pending,
      winners: raffle.winners.map((winner) => ({ status: winner.status, claimDeadline: winner.claim_deadline })),
    }, now, 'team'),
    dates: { end_date: raffle.end_date?.toISOString() ?? null, draw_date: raffle.draw_date?.toISOString() ?? null, pausedAt: raffle.automation_paused_at?.toISOString() ?? null },
    tabs,
    actions: can(role, 'raffles.manage') ? raffleActions(raffle, untouched) : [],
    replacesFeatured: raffle.status === 'draft' && raffle.is_trending ? await featuredRaffles(id) : [],
  };
}

export async function loadRaffleSummary(id: string, role: string) {
  if (!isUuid(id) || !can(role, 'raffles.view_all')) return null;
  const raffle = await prisma.raffles.findUnique({
    where: { id },
    select: {
      id: true, status: true, description: true, terms: true, entry_mode: true, ticket_price: true, total_winners: true, max_entries_per_user: true, start_date: true, end_date: true, draw_date: true,
      review_hours: true, postpone_days: true, claim_days: true, is_trending: true, min_tickets: true, min_amount_cents: true, prize_cost: true, extra_costs: true, postponed_count: true,
      live_events: { orderBy: { start_at: 'desc' }, take: 1, select: { id: true, title: true, start_at: true, status: true, stream_url: true, is_visible: true } },
    },
  });
  if (!raffle || !canOpen(role, raffle.status)) return null;

  const [bySource, people, sales] = await Promise.all([
    prisma.raffle_entries.groupBy({ by: ['entry_source'], where: { raffle_id: id, excluded_at: null }, _count: true }),
    prisma.raffle_entries.findMany({ where: { raffle_id: id, excluded_at: null }, distinct: ['user_id'], select: { user_id: true } }),
    raffleSales(prisma, [id]),
  ]);
  const sold = bySource.find((row) => row.entry_source === 'manual_purchase')?._count ?? 0;
  const { min_tickets, min_amount_cents, prize_cost, extra_costs, postponed_count, live_events, ...visible } = raffle;
  const entries = bySource.reduce((sum, row) => sum + row._count, 0);
  const goal = { min_tickets, min_amount_cents };
  const reports = can(role, 'reports.view');
  const [finance, closing] = await Promise.all([
    reports ? raffleFinance(id, sales.get(id)!, { minTickets: min_tickets, minAmount: min_amount_cents === null ? null : min_amount_cents / 100, costs: (prize_cost ?? 0) + (extra_costs ?? 0) }) : null,
    reports && ['active', 'verifying'].includes(raffle.status) ? closingToday() : null,
  ]);

  /** Lo mismo que decidiría el sistema si la venta terminara en este momento */
  async function closingToday() {
    const [pending, settings] = await Promise.all([prisma.payment_transactions.count({ where: { raffle_id: id, status: 'pending', is_late: false } }), getRaffleSettings()]);
    const valid = raffle!.entry_mode === 'tickets_only' ? sold : raffle!.entry_mode === 'subscribers_only' ? entries - sold : entries;
    const { outcome } = closingOutcome({ entryMode: raffle!.entry_mode, sales: sales.get(id)!, goal, entries: valid, postponedCount: postponed_count });
    return { outcome, pending, postponeDays: raffle!.postpone_days ?? settings.postponeDays };
  }

  return toPlain({
    ...visible,
    sold,
    free: entries - sold,
    participants: people.length,
    goalPercent: goalPercent(sales.get(id)!, goal),
    event: live_events[0] ?? null,
    ...(finance ? { finance } : {}),
    ...(closing ? { closing } : {}),
  });
}
export type RaffleSummary = NonNullable<Awaited<ReturnType<typeof loadRaffleSummary>>>;

/** Las devoluciones pendientes ya se restan: ese dinero no es del negocio */
async function raffleFinance(raffleId: string, sales: RaffleSales, { minTickets, minAmount, costs }: { minTickets: number | null; minAmount: number | null; costs: number }) {
  const [received, refunds] = await Promise.all([
    sumReceived({ raffleId }),
    prisma.refunds.aggregate({ where: { raffle_id: raffleId, status: { not: 'dismissed' } }, _sum: { amount: true } }),
  ]);
  const [income, returned] = [received, fromCents(toCents(refunds._sum.amount ?? 0))];
  return { received: income, refunds: returned, costs, profit: Math.round((income - returned - costs) * 100) / 100, minTickets, minAmount, goalTickets: sales.tickets, goalAmount: fromCents(sales.cents) };
}

export async function loadRaffleTickets(id: string, params: { q?: string; page: number }) {
  const q = searchTerm(params.q);
  const where: Prisma.raffle_entriesWhereInput = {
    raffle_id: id,
    ...(q ? { OR: [{ ticket_number: { contains: q.replace(/^#/, ''), mode: 'insensitive' } }, { profiles: { full_name: { contains: q, mode: 'insensitive' } } }] } : {}),
  };
  const total = await prisma.raffle_entries.count({ where });
  const { page, pages, skip, take } = pageRange(total, params.page);
  const entries = await prisma.raffle_entries.findMany({
    where, skip, take, orderBy: [{ ticket_number: 'asc' }],
    select: { id: true, ticket_number: true, entry_source: true, is_winner: true, excluded_at: true, created_at: true, profiles: { select: { full_name: true } } },
  });
  const rows = entries.map((entry) => ({ id: entry.id, number: entry.ticket_number, person: entry.profiles.full_name, source: entry.entry_source, winner: entry.is_winner, excluded: entry.excluded_at !== null, at: entry.created_at.toISOString() }));
  return { rows, total, page, pages } satisfies Page<unknown>;
}

export type HistoryRow = { id: string; at: string; text: string };

/** Lo que pasó con el sorteo, sus pagos, ganadores y devoluciones. Nunca envía los datos técnicos del registro. */
export async function loadRaffleHistory(id: string, requested: number): Promise<Page<HistoryRow>> {
  const scope = Prisma.sql`
    (entity_type = 'raffle' AND entity_id = ${id})
    OR (entity_type = 'payment' AND entity_id IN (SELECT id::text FROM payment_transactions WHERE raffle_id = ${id}::uuid))
    OR (entity_type = 'winner' AND entity_id IN (SELECT id::text FROM winners WHERE raffle_id = ${id}::uuid))
    OR (entity_type = 'refund' AND entity_id IN (SELECT id::text FROM refunds WHERE raffle_id = ${id}::uuid))`;
  const [{ total }] = await prisma.$queryRaw<Array<{ total: number }>>`SELECT COUNT(*)::int AS total FROM audit_logs WHERE ${scope}`;
  const { page, pages, skip, take } = pageRange(total, requested);
  const logs = await prisma.$queryRaw<Array<{ id: string; action: string; data: unknown; actor_role: string | null; full_name: string | null; created_at: Date }>>`
    SELECT l.id, l.action, l.data, l.actor_role, p.full_name, l.created_at
    FROM (SELECT * FROM audit_logs WHERE ${scope}) l LEFT JOIN profiles p ON p.id = l.actor_id
    ORDER BY l.created_at DESC, l.id LIMIT ${take} OFFSET ${skip}`;
  return { rows: logs.map((log) => ({ id: log.id, at: log.created_at.toISOString(), text: describeAudit(log, log.full_name) })), total, page, pages };
}

export const RAFFLE_FILTERS = {
  'en-curso': ['active', 'verifying', 'closed', 'drawn'],
  borradores: ['draft'],
  terminados: ['completed', 'canceled'],
  todos: ['draft', 'active', 'verifying', 'closed', 'drawn', 'completed', 'canceled'],
} as const;
export type RaffleFilter = keyof typeof RAFFLE_FILTERS;

/** Lista de sorteos con su etapa. Mismas reglas de acceso que la ficha. */
export async function loadRaffleList(role: string, params: { state?: RaffleFilter; q?: string; page: number }, now: Date) {
  const allowed = (state: RaffleFilter) => RAFFLE_FILTERS[state].filter((status) => canOpen(role, status));
  const state = params.state ?? 'en-curso';
  const q = searchTerm(params.q);
  const where: Prisma.rafflesWhereInput = {
    status: { in: allowed(state) },
    ...(q ? { OR: [{ title: { contains: q, mode: 'insensitive' } }, { prize_description: { contains: q, mode: 'insensitive' } }] } : {}),
  };
  const [total, grouped] = await Promise.all([prisma.raffles.count({ where }), prisma.raffles.groupBy({ by: ['status'], _count: true })]);
  const { page, pages, skip, take } = pageRange(total, params.page);
  const raffles = await prisma.raffles.findMany({
    where, skip, take,
    orderBy: state === 'en-curso' ? [{ draw_date: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }] : [{ created_at: 'desc' }, { id: 'asc' }],
    select: {
      id: true, title: true, status: true, prize_category: true, image_url: true, end_date: true, draw_date: true, min_tickets: true, min_amount_cents: true,
      automation_paused_at: true, pause_reason: true, postponed_count: true, cancel_reason: true,
      winners: { where: { status: { not: 'forfeited' } }, select: { status: true, claim_deadline: true } },
      _count: { select: { raffle_entries: { where: { entry_source: 'manual_purchase', excluded_at: null } }, payment_transactions: { where: { status: 'pending' } } } },
    },
  });
  const sales = await raffleSales(prisma, raffles.map((raffle) => raffle.id));
  const counts = Object.fromEntries(
    (Object.keys(RAFFLE_FILTERS) as RaffleFilter[]).map((key) => {
      const statuses: readonly string[] = allowed(key);
      return [key, grouped.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + row._count, 0)];
    }),
  ) as Record<RaffleFilter, number>;
  return {
    rows: raffles.map((raffle) => ({
      id: raffle.id, title: raffle.title, status: raffle.status, category: raffle.prize_category, imageUrl: raffle.image_url, paused: raffle.automation_paused_at !== null && raffle.status !== 'canceled',
      sold: raffle._count.raffle_entries, pendingPayments: raffle._count.payment_transactions, goalPercent: goalPercent(sales.get(raffle.id)!, raffle),
      stage: raffleStage({
        status: raffle.status, endDate: raffle.end_date, drawDate: raffle.draw_date, pausedAt: raffle.automation_paused_at, pauseReason: raffle.pause_reason,
        postponedCount: raffle.postponed_count, cancelReason: raffle.cancel_reason, pendingPayments: raffle._count.payment_transactions,
        winners: raffle.winners.map((winner) => ({ status: winner.status, claimDeadline: winner.claim_deadline })),
      }, now, 'team'),
    })),
    total, page, pages, counts,
  };
}
export type RaffleListPage = Awaited<ReturnType<typeof loadRaffleList>>;
