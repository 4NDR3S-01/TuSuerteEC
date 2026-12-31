import 'server-only';

import { Prisma } from '@prisma/client';
import { prisma, toPlain } from '../db';
import { findMatches } from '../payments/duplicates';
import { AWAITING_STATUSES } from '../raffle/winners';
import { getRaffleSettings } from '../settings';
import { isUuid, pageRange, type Page, searchTerm } from './page';

/** Consultas compartidas por los paneles de staff y administración. Siempre por páginas. */

const contains = (q: string) => ({ contains: q, mode: 'insensitive' as const });

// ---------------------------------------------------------------------------
// Pagos
// ---------------------------------------------------------------------------

const PAYMENT_INCLUDE = {
  profiles: { select: { id: true, full_name: true, email: true, id_number: true, balance_account: { select: { cents: true } } } },
  payment_methods: { select: { id: true, name: true, type: true, icon: true } },
  raffles: { select: { id: true, title: true, status: true } },
  subscriptions: { select: { id: true, plan_id: true, plans: { select: { name: true } } } },
  discount_redemptions: { orderBy: { amount: 'desc' }, select: { amount: true, discount_codes: { select: { code: true, source: true } } } },
  reviewer: { select: { full_name: true } },
  refunds: { orderBy: { created_at: 'asc' }, select: { id: true, amount: true, status: true } },
  corrections: { orderBy: { created_at: 'desc' }, select: { id: true, kind: true, reason: true, created_at: true, actor: { select: { full_name: true } } } },
  _count: { select: { raffle_entries: { where: { excluded_at: null } } } },
} satisfies Prisma.payment_transactionsInclude;

export type PaymentStatusFilter = 'pending' | 'approved' | 'rejected' | 'all';
const PAYMENT_FILTERS: Record<PaymentStatusFilter, Prisma.payment_transactionsWhereInput> = {
  pending: { status: 'pending' },
  approved: { status: { in: ['approved', 'completed'] } },
  rejected: { status: 'rejected' },
  all: { status: { in: ['pending', 'approved', 'completed', 'rejected'] } },
};

async function paymentRows(where: Prisma.payment_transactionsWhereInput, extra: Omit<Prisma.payment_transactionsFindManyArgs, 'where' | 'include' | 'select'> = {}) {
  const payments = await prisma.payment_transactions.findMany({ ...extra, where, include: PAYMENT_INCLUDE });
  // Otras solicitudes con la misma referencia o el mismo archivo: puede ser una sola transferencia usada dos veces
  const matches = await findMatches(prisma, payments.map((payment) => payment.id));
  return toPlain(payments.map((payment) => ({ ...payment, matches: matches.get(payment.id) ?? [], duplicate: matches.has(payment.id) })));
}

export type PaymentRow = Awaited<ReturnType<typeof paymentRows>>[number];

/**
 * Hasta cuándo conviene revisar cada pago pendiente. El de un sorteo lo detiene si pasa su plazo de revisión;
 * los demás (planes y pagos fuera de plazo) cuentan desde que se enviaron.
 */
async function pendingByDeadline(where: Prisma.payment_transactionsWhereInput) {
  const [rows, { reviewHours }] = await Promise.all([
    prisma.payment_transactions.findMany({ where, select: { id: true, is_late: true, submitted_at: true, created_at: true, raffles: { select: { status: true, end_date: true, review_hours: true } } } }),
    getRaffleSettings(),
  ]);
  return rows
    .map(({ id, is_late, submitted_at, created_at, raffles: raffle }) => {
      const sent = submitted_at ?? created_at;
      const stops = !is_late && raffle?.end_date && ['active', 'verifying'].includes(raffle.status);
      const from = stops ? raffle.end_date! : sent;
      return { id, sent: sent.getTime(), due: new Date(from.getTime() + (raffle?.review_hours ?? reviewHours) * 3_600_000) };
    })
    .sort((a, b) => a.due.getTime() - b.due.getTime() || a.sent - b.sent || a.id.localeCompare(b.id));
}
export type PaymentsPage = Page<PaymentRow & { /** Solo en los pendientes */ due?: string }> & { selected: PaymentRow | null; counts: Record<PaymentStatusFilter, number> };

export async function loadPayments(params: { raffleId?: string; status?: PaymentStatusFilter; q?: string; page: number; selected?: string }): Promise<PaymentsPage> {
  const status = params.status ?? 'pending';
  const scope: Prisma.payment_transactionsWhereInput = params.raffleId ? { raffle_id: params.raffleId } : {};
  const q = searchTerm(params.q);
  const where: Prisma.payment_transactionsWhereInput = {
    ...scope,
    ...PAYMENT_FILTERS[status],
    ...(q ? { OR: [{ profiles: { OR: [{ full_name: contains(q) }, { id_number: contains(q) }, { email: contains(q) }] } }, { receipt_reference: contains(q) }] } : {}),
  };
  const [total, grouped] = await Promise.all([
    prisma.payment_transactions.count({ where }),
    prisma.payment_transactions.groupBy({ by: ['status'], where: scope, _count: true }),
  ]);
  const { page, pages, skip, take } = pageRange(total, params.page);
  // El identificador desempata: sin él, una fila puede repetirse entre páginas
  const orderBy: Prisma.payment_transactionsOrderByWithRelationInput[] =
    status === 'all' ? [{ created_at: 'desc' }, { id: 'asc' }] : [{ reviewed_at: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }];
  // Los pendientes se ordenan aquí: su plazo depende del sorteo y de los ajustes
  const pendingPage = async () => {
    const order = (await pendingByDeadline(where)).slice(skip, skip + take);
    const found = await paymentRows({ id: { in: order.map((item) => item.id) } });
    return order.flatMap(({ id, due }) => found.filter((row) => row.id === id).map((row) => ({ ...row, due: due.toISOString() })));
  };
  const [rows, selected] = await Promise.all([
    status === 'pending' ? pendingPage() : paymentRows(where, { orderBy, skip, take }),
    isUuid(params.selected) ? paymentRows({ id: params.selected }) : [],
  ]);
  const count = (...statuses: string[]) => grouped.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + row._count, 0);
  return {
    rows, total, page, pages, selected: selected[0] ?? null,
    counts: { pending: count('pending'), approved: count('approved', 'completed'), rejected: count('rejected'), all: count('pending', 'approved', 'completed', 'rejected') },
  };
}

// ---------------------------------------------------------------------------
// Ganadores
// ---------------------------------------------------------------------------

export const WINNER_FILTERS = {
  open: { status: { in: [...AWAITING_STATUSES, 'accepted'] } },
  accepted: { status: 'accepted' },
  delivered: { status: 'prize_delivered' },
  forfeited: { status: 'forfeited' },
  all: {},
} satisfies Record<string, Prisma.winnersWhereInput>;
export type WinnerFilter = keyof typeof WINNER_FILTERS;

const WINNER_INCLUDE = {
  raffles: { select: { id: true, title: true, draw_date: true } },
  profiles: { select: { id: true, full_name: true, email: true, phone_number: true } },
  raffle_entries: { select: { ticket_number: true } },
  contacts: { orderBy: { created_at: 'desc' }, take: 10, select: { id: true, result: true, note: true, created_at: true, actor: { select: { full_name: true } } } },
} satisfies Prisma.winnersInclude;
const WINNER_ORDER: Prisma.winnersOrderByWithRelationInput[] = [{ created_at: 'desc' }, { prize_position: 'asc' }, { id: 'asc' }];

/** Dentro de un sorteo se listan por puesto; entre sorteos, primero lo más reciente */
async function winnerRows(where: Prisma.winnersWhereInput, range: { skip?: number; take?: number } = {}) {
  const orderBy: Prisma.winnersOrderByWithRelationInput[] = where.raffle_id ? [{ prize_position: 'asc' }, { created_at: 'asc' }, { id: 'asc' }]
    // Por resolver: primero quien falta contactar, después quien debe aceptar y al final las entregas; en cada grupo, lo que vence antes
    : where.status === WINNER_FILTERS.open.status ? [{ status: 'desc' }, { claim_deadline: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }] : WINNER_ORDER;
  return toPlain(await prisma.winners.findMany({ where, include: WINNER_INCLUDE, orderBy, ...range }));
}
export type WinnerRow = Awaited<ReturnType<typeof winnerRows>>[number];
export type WinnersPage = Page<WinnerRow> & { counts: Record<WinnerFilter, number> };

function winnersWhere(params: { raffleId?: string; state?: WinnerFilter; q?: string }): Prisma.winnersWhereInput {
  const q = searchTerm(params.q);
  return {
    ...(params.raffleId ? { raffle_id: params.raffleId } : {}),
    ...WINNER_FILTERS[params.state ?? 'open'],
    ...(q ? { OR: [{ profiles: { OR: [{ full_name: contains(q) }, { email: contains(q) }] } }, { raffles: { title: contains(q) } }, { raffle_entries: { ticket_number: contains(q.replace(/^#/, '')) } }] } : {}),
  };
}

/** Con `selected`, la lista contiene solo a esa persona */
export async function loadWinnersPage(params: { raffleId?: string; state?: WinnerFilter; q?: string; page: number; selected?: string }): Promise<WinnersPage> {
  const scope = params.raffleId ? { raffle_id: params.raffleId } : {};
  const where = isUuid(params.selected) ? { ...scope, id: params.selected } : winnersWhere(params);
  const filters = Object.keys(WINNER_FILTERS) as WinnerFilter[];
  const [total, ...counts] = await Promise.all([prisma.winners.count({ where }), ...filters.map((state) => prisma.winners.count({ where: { ...scope, ...WINNER_FILTERS[state] } }))]);
  const { page, pages, skip, take } = pageRange(total, params.page);
  return {
    rows: await winnerRows(where, { skip, take }), total, page, pages,
    counts: Object.fromEntries(filters.map((state, index) => [state, counts[index]])) as Record<WinnerFilter, number>,
  };
}

/** Todos los que cumplen el filtro, para descargar */
export function loadWinnersForExport(params: { raffleId?: string; state?: WinnerFilter; q?: string }) {
  return winnerRows(winnersWhere(params));
}

// ---------------------------------------------------------------------------
// Devoluciones
// ---------------------------------------------------------------------------

export const REFUND_STATES = ['ready', 'requested', 'paid', 'dismissed'] as const;
export type RefundState = (typeof REFUND_STATES)[number];

// Sin el número cifrado: el número completo solo sale por la acción auditada
const REFUND_SELECT = {
  id: true, transaction_id: true, destination: true, amount: true, currency: true, reason: true, status: true, bank_name: true, account_type: true, account_last4: true,
  transfer_reference: true, receipt_url: true, dismiss_reason: true, created_at: true, ready_at: true, paid_at: true,
  profiles: { select: { full_name: true, id_number: true, email: true, phone_number: true } },
  raffles: { select: { title: true } },
} as const;

async function refundRows(where: Prisma.refundsWhereInput, extra: Pick<Prisma.refundsFindManyArgs, 'orderBy' | 'skip' | 'take'>) {
  return toPlain(await prisma.refunds.findMany({ ...extra, where, select: REFUND_SELECT }));
}
export type RefundRow = Awaited<ReturnType<typeof refundRows>>[number];
export type RefundsPage = Page<RefundRow> & { counts: Record<RefundState, number> };

export async function loadRefundsPage(params: { raffleId?: string; state?: RefundState; page: number; selected?: string }): Promise<RefundsPage> {
  const state = params.state ?? 'ready';
  const scope = params.raffleId ? { raffle_id: params.raffleId } : {};
  const where = isUuid(params.selected) ? { ...scope, id: params.selected } : { ...scope, status: state };
  const [total, grouped] = await Promise.all([prisma.refunds.count({ where }), prisma.refunds.groupBy({ by: ['status'], where: scope, _count: true })]);
  const { page, pages, skip, take } = pageRange(total, params.page);
  const orderBy: Prisma.refundsOrderByWithRelationInput[] = state === 'ready' || state === 'requested' ? [{ created_at: 'asc' }, { id: 'asc' }] : [{ updated_at: 'desc' }, { id: 'asc' }];
  return {
    rows: await refundRows(where, { orderBy, skip, take }), total, page, pages,
    counts: Object.fromEntries(REFUND_STATES.map((value) => [value, grouped.find((row) => row.status === value)?._count ?? 0])) as Record<RefundState, number>,
  };
}

// ---------------------------------------------------------------------------
// Transmisiones
// ---------------------------------------------------------------------------

/** `drafts`: solo administración ve los sorteos sin publicar */
export async function loadLiveEvents({ drafts }: { drafts: boolean }) {
  const [events, totalCount, raffles] = await Promise.all([
    prisma.live_events.findMany({ include: { raffles: { select: { id: true, title: true } } }, orderBy: { start_at: 'desc' } }),
    prisma.live_events.count(),
    prisma.raffles.findMany({ where: { status: { in: ['active', 'verifying', 'closed', ...(drafts ? ['draft'] : [])] } }, select: { id: true, title: true }, orderBy: { title: 'asc' } }),
  ]);
  return { events: toPlain(events), totalCount, raffles };
}
