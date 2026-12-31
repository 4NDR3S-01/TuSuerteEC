import 'server-only';

import type { Prisma } from '@prisma/client';
import { TOPUP } from '../balance/method';
import { prisma } from '../db';
import { formatDateTime, formatPrice, timeLeft } from '../format';
import { goalPercent } from '../raffle/goal';
import { raffleSales } from '../raffle/sales';
import { ABANDONED, awaitingProof, toPurchase, PURCHASE_SELECT } from '../payments/purchase';
import { raffleStage, type StageInfo } from '../raffle/stage';
import { AWAITING_STATUSES } from '../raffle/winners';
import { pageRange, type Page } from './page';

/** Lo que ve cada participante de lo suyo. Nunca sale la meta en cantidad ni datos de otra persona. */

const DAY_MS = 86_400_000;
/** Un rechazo más antiguo ya no se muestra como tarea */
const REJECTED_DAYS = 7;
const PAID = ['approved', 'completed'];

/** Todavía se puede comprar: solo entonces tiene sentido pedir que envíe otro pago */
const onSale = (now: Date): Prisma.rafflesWhereInput => ({ status: 'active', automation_paused_at: null, OR: [{ end_date: null }, { end_date: { gt: now } }] });

export type Todo = { id: string; kind: 'prize' | 'purchase' | 'refund' | 'payment'; title: string; detail: string; deadline: string | null; href: string };

/** Lo que la persona debe hacer, de lo más urgente a lo menos */
export async function loadTodos(userId: string, now: Date): Promise<Todo[]> {
  const mine = { user_id: userId };
  const [prizes, purchases, refunds, rejected] = await Promise.all([
    prisma.winners.findMany({
      where: { ...mine, status: { in: [...AWAITING_STATUSES] }, raffles: { status: 'drawn' } },
      orderBy: { claim_deadline: { sort: 'asc', nulls: 'last' } },
      select: { id: true, claim_deadline: true, raffles: { select: { title: true } } },
    }),
    prisma.payment_transactions.findMany({ where: { ...mine, ...awaitingProof(now) }, orderBy: { expires_at: 'asc' }, select: PURCHASE_SELECT }),
    prisma.refunds.findMany({ where: { ...mine, status: 'requested' }, orderBy: { created_at: 'asc' }, select: { id: true, transaction_id: true, amount: true, currency: true, raffles: { select: { title: true } } } }),
    prisma.payment_transactions.findMany({
      where: { ...mine, status: 'rejected', reviewed_at: { gt: new Date(now.getTime() - REJECTED_DAYS * DAY_MS) }, refunds: { none: { status: { not: 'dismissed' } } }, OR: [{ raffle_id: null }, { raffles: onSale(now) }] },
      orderBy: { reviewed_at: 'desc' },
      take: 10,
      select: { id: true, raffle_id: true, transaction_type: true, rejection_reason: true, created_at: true, raffles: { select: { title: true } } },
    }),
  ]);
  // Si después envió otro pago para lo mismo, ya lo corrigió
  const retried = rejected.length === 0 ? [] : await prisma.payment_transactions.findMany({
    where: { ...mine, status: { in: ['awaiting', 'pending', ...PAID] }, created_at: { gt: new Date(Math.min(...rejected.map((row) => row.created_at.getTime()))) } },
    select: { raffle_id: true, transaction_type: true, created_at: true },
  });
  const open = rejected.filter((row) => !retried.some((other) => other.transaction_type === row.transaction_type && other.raffle_id === row.raffle_id && other.created_at > row.created_at));

  return [
    ...prizes.map((row): Todo => ({
      id: row.id, kind: 'prize', title: `Acepta tu premio de "${row.raffles.title}"`,
      detail: row.claim_deadline ? `${timeLeft(row.claim_deadline, now)}: hasta el ${formatDateTime(row.claim_deadline)}.` : 'Confírmanos que lo quieres recibir.',
      deadline: row.claim_deadline?.toISOString() ?? null, href: '/app',
    })),
    ...purchases.map(toPurchase).map((row): Todo => ({
      id: row.id, kind: 'purchase', title: `Termina tu compra: ${row.concept}`,
      detail: `Transfiere ${formatPrice(row.amount, row.currency)} y sube el comprobante hasta el ${formatDateTime(row.expiresAt)}.`, deadline: row.expiresAt, href: `/app/pagos/${row.id}`,
    })),
    ...refunds.map((row): Todo => ({
      id: row.id, kind: 'refund', title: `Dinos dónde devolverte ${formatPrice(row.amount, row.currency)}`,
      detail: `Falta la cuenta bancaria a tu nombre${row.raffles ? ` por el sorteo "${row.raffles.title}"` : ''}.`, deadline: null, href: row.transaction_id ? `/app/pagos/${row.transaction_id}` : '/app/saldo',
    })),
    ...open.map((row): Todo => ({
      id: row.id, kind: 'payment', title: `No pudimos verificar tu pago${row.raffles ? ` de "${row.raffles.title}"` : row.transaction_type === TOPUP ? ' de la recarga' : ' del plan'}`,
      detail: row.rejection_reason ? `Motivo: ${row.rejection_reason}` : 'Revisa el detalle y corrige el comprobante.', deadline: null, href: `/app/pagos/${row.id}`,
    })),
  ];
}

/** Premios que faltan aceptar o recibir */
export async function loadOpenPrizes(userId: string, now: Date) {
  const prizes = await prisma.winners.findMany({
    where: { user_id: userId, status: { notIn: ['forfeited', 'prize_delivered'] } },
    orderBy: { claim_deadline: { sort: 'asc', nulls: 'last' } },
    select: { id: true, status: true, prize_position: true, claim_deadline: true, raffles: { select: { title: true, prize_description: true } } },
  });
  return prizes.map((win) => ({
    id: win.id, status: win.status, position: win.prize_position, deadline: win.claim_deadline?.toISOString() ?? null,
    left: win.claim_deadline ? timeLeft(win.claim_deadline, now) : null, raffleTitle: win.raffles.title, description: win.raffles.prize_description,
  }));
}

export const PARTICIPATION_VIEWS = ['en-juego', 'terminados'] as const;
export type ParticipationView = (typeof PARTICIPATION_VIEWS)[number];
const VIEW_STATUSES: Record<ParticipationView, string[]> = { 'en-juego': ['active', 'verifying', 'closed'], terminados: ['drawn', 'completed', 'canceled'] };

const PAYMENT_SELECT = {
  id: true, raffle_id: true, transaction_type: true, status: true, amount: true, currency: true, receipt_reference: true, rejection_reason: true, created_at: true, metadata: true, refunds: { orderBy: { created_at: 'desc' }, take: 1, select: { status: true } }, raffles: { select: { title: true } },
} as const;

function paymentOf(row: Prisma.payment_transactionsGetPayload<{ select: typeof PAYMENT_SELECT }>) {
  const metadata = (row.metadata ?? {}) as { tickets_requested?: number; tickets_issued?: number; plan_name?: string };
  return {
    id: row.id, status: row.status, amount: row.amount, currency: row.currency, reference: row.receipt_reference, rejection: row.rejection_reason, at: row.created_at.toISOString(),
    tickets: Number(metadata.tickets_issued ?? metadata.tickets_requested) || 1, plan: metadata.plan_name ?? null, topup: row.transaction_type === TOPUP, raffle: row.raffles?.title ?? null, refund: row.refunds[0]?.status ?? null,
  };
}
export type ParticipationPayment = ReturnType<typeof paymentOf>;

export type Participation = {
  id: string;
  title: string;
  status: string;
  imageUrl: string | null;
  category: string | null;
  drawDate: string | null;
  goalPercent: number | null;
  stage: StageInfo;
  tickets: Array<{ number: string; winner: boolean; byPlan: boolean }>;
  payments: ParticipationPayment[];
  /** Motivo por el que sus boletos ya no participan */
  excluded: string | null;
  prize: { status: string; position: number | null } | null;
};

/** Un sorteo por fila, con los boletos, los pagos y el premio de esa persona juntos */
export async function loadParticipations(userId: string, view: ParticipationView, requested: number, now: Date): Promise<Page<Participation>> {
  const mine = { user_id: userId };
  const where: Prisma.rafflesWhereInput = {
    status: { in: VIEW_STATUSES[view] },
    OR: [{ raffle_entries: { some: mine } }, { payment_transactions: { some: { ...mine, transaction_type: 'raffle_ticket', status: { notIn: ABANDONED } } } }],
  };
  const total = await prisma.raffles.count({ where });
  const { page, pages, skip, take } = pageRange(total, requested);
  const raffles = await prisma.raffles.findMany({
    where, skip, take, orderBy: [{ draw_date: { sort: view === 'en-juego' ? 'asc' : 'desc', nulls: 'last' } }, { id: 'asc' }],
    select: { id: true, title: true, status: true, image_url: true, prize_category: true, end_date: true, draw_date: true, automation_paused_at: true, postponed_count: true, cancel_reason: true, min_tickets: true, min_amount_cents: true },
  });
  const ids = raffles.map((raffle) => raffle.id);
  if (ids.length === 0) return { rows: [], total, page, pages };

  const [entries, payments, winners, sales] = await Promise.all([
    prisma.raffle_entries.findMany({ where: { ...mine, raffle_id: { in: ids }, voided: false }, orderBy: { ticket_number: 'asc' }, select: { raffle_id: true, ticket_number: true, is_winner: true, entry_source: true, excluded_reason: true } }),
    prisma.payment_transactions.findMany({ where: { ...mine, transaction_type: 'raffle_ticket', raffle_id: { in: ids }, status: { notIn: ABANDONED } }, orderBy: { created_at: 'desc' }, select: PAYMENT_SELECT }),
    prisma.winners.findMany({ where: { raffle_id: { in: ids } }, select: { raffle_id: true, user_id: true, status: true, prize_position: true, claim_deadline: true } }),
    raffleSales(prisma, ids),
  ]);

  const rows = raffles.map((raffle): Participation => {
    const here = <T extends { raffle_id: string | null }>(items: T[]) => items.filter((item) => item.raffle_id === raffle.id);
    const prize = here(winners).find((winner) => winner.user_id === userId && winner.status !== 'forfeited');
    return {
      id: raffle.id, title: raffle.title, status: raffle.status, imageUrl: raffle.image_url, category: raffle.prize_category, drawDate: raffle.draw_date?.toISOString() ?? null,
      goalPercent: ['active', 'verifying'].includes(raffle.status) ? goalPercent(sales.get(raffle.id)!, raffle) : null,
      stage: raffleStage({
        status: raffle.status, endDate: raffle.end_date, drawDate: raffle.draw_date, pausedAt: raffle.automation_paused_at, pauseReason: null, postponedCount: raffle.postponed_count, cancelReason: raffle.cancel_reason,
        pendingPayments: 0, winners: here(winners).map((winner) => ({ status: winner.status, claimDeadline: winner.claim_deadline })),
      }, now, 'public'),
      tickets: here(entries).map((entry) => ({ number: entry.ticket_number, winner: entry.is_winner, byPlan: entry.entry_source === 'subscription' })),
      payments: here(payments).map(paymentOf),
      excluded: here(entries).find((entry) => entry.excluded_reason)?.excluded_reason ?? null,
      prize: prize ? { status: prize.status, position: prize.prize_position } : null,
    };
  });
  return { rows, total, page, pages };
}

/** Todo lo que ha pagado, de lo más reciente a lo más antiguo: boletos, planes y sus devoluciones */
export async function loadMyPayments(userId: string, requested: number): Promise<Page<ParticipationPayment>> {
  const where: Prisma.payment_transactionsWhereInput = { user_id: userId, status: { notIn: ABANDONED } };
  const total = await prisma.payment_transactions.count({ where });
  const { page, pages, skip, take } = pageRange(total, requested);
  const rows = await prisma.payment_transactions.findMany({ where, orderBy: [{ created_at: 'desc' }, { id: 'asc' }], skip, take, select: PAYMENT_SELECT });
  return { rows: rows.map(paymentOf), total, page, pages };
}

/** Pagos que el equipo todavía no revisa */
export async function loadInReview(userId: string): Promise<ParticipationPayment[]> {
  const rows = await prisma.payment_transactions.findMany({ where: { user_id: userId, status: 'pending' }, orderBy: { created_at: 'desc' }, take: 10, select: PAYMENT_SELECT });
  return rows.map(paymentOf);
}
