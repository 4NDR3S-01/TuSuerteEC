import { inForce } from '../subscriptions/terms';
import 'server-only';

import type { Prisma } from '@prisma/client';
import { balanceOf } from '../balance/ledger';
import { prisma, toPlain } from '../db';
import { loadMovements } from './balance';
import { isUuid, pageRange, searchTerm, type Page } from './page';

/** Personas: solo para quien tiene `users.manage` */

export const PEOPLE_STATES = ['todas', 'participantes', 'equipo', 'suspendidas'] as const;
export type PeopleState = (typeof PEOPLE_STATES)[number];
type PeopleParams = { q?: string; state?: PeopleState };

const STATE_FILTERS: Record<PeopleState, Prisma.profilesWhereInput> = {
  todas: {},
  participantes: { role: 'participant' },
  equipo: { role: { not: 'participant' } },
  suspendidas: { user: { suspended_at: { not: null } } },
};
const PERSON_SELECT = {
  id: true, full_name: true, email: true, role: true, phone_number: true, id_number: true, address: true, created_at: true,
  user: { select: { suspended_at: true, suspension_code: true, suspension_reason: true } },
  cities: { select: { name: true } },
} as const;

function whereOf({ q, state = 'todas' }: PeopleParams): Prisma.profilesWhereInput {
  const term = searchTerm(q);
  const contains = { contains: term, mode: 'insensitive' as const };
  return { ...STATE_FILTERS[state], ...(term ? { OR: [{ full_name: contains }, { id_number: contains }, { email: contains }, { phone_number: contains }] } : {}) };
}

async function peopleRows(where: Prisma.profilesWhereInput, extra: { skip?: number; take: number }) {
  const rows = await prisma.profiles.findMany({ ...extra, where, select: PERSON_SELECT, orderBy: [{ created_at: 'desc' }, { id: 'asc' }] });
  return toPlain(rows).map(({ user, cities, ...profile }) => ({ ...profile, city: cities?.name ?? null, suspended_at: user.suspended_at, suspension_code: user.suspension_code, suspension_reason: user.suspension_reason }));
}

export type PersonRow = Awaited<ReturnType<typeof peopleRows>>[number];

export async function loadPeople(params: PeopleParams & { page: number }): Promise<Page<PersonRow> & { counts: Record<PeopleState, number> }> {
  const where = whereOf(params);
  const [total, ...found] = await Promise.all([prisma.profiles.count({ where }), ...PEOPLE_STATES.map((state) => prisma.profiles.count({ where: STATE_FILTERS[state] }))]);
  const { page, pages, skip, take } = pageRange(total, params.page);
  return { rows: await peopleRows(where, { skip, take }), total, page, pages, counts: Object.fromEntries(PEOPLE_STATES.map((state, index) => [state, found[index]])) as Record<PeopleState, number> };
}

export const loadPeopleForExport = (params: PeopleParams) => peopleRows(whereOf(params), { take: 50_000 });

/** Últimos registros de cada tipo que muestra la ficha; los totales siempre son completos */
const RECENT = 50;

/** Todo lo de una persona para atender un reclamo sin buscar en varias listas */
export async function loadPerson(id: string) {
  if (!isUuid(id)) return null;
  const [person] = await peopleRows({ id }, { take: 1 });
  if (!person) return null;

  const mine = { user_id: id };
  const recent = { take: RECENT, orderBy: { created_at: 'desc' as const } };
  const [entryCounts, paymentsTotal, payments, prizesTotal, prizes, refunds, subscription, movements, balance] = await Promise.all([
    prisma.raffle_entries.groupBy({ by: ['raffle_id'], where: { ...mine, voided: false }, _count: true, _max: { created_at: true }, orderBy: { _max: { created_at: 'desc' } } }),
    prisma.payment_transactions.count({ where: mine }),
    prisma.payment_transactions.findMany({
      ...recent, where: mine,
      select: { id: true, amount: true, status: true, transaction_type: true, receipt_reference: true, created_at: true, raffles: { select: { title: true } }, subscriptions: { select: { plans: { select: { name: true } } } } },
    }),
    prisma.winners.count({ where: mine }),
    prisma.winners.findMany({ ...recent, where: mine, select: { id: true, status: true, prize_position: true, claim_deadline: true, created_at: true, raffles: { select: { id: true, title: true } }, raffle_entries: { select: { ticket_number: true } } } }),
    prisma.refunds.findMany({ ...recent, where: mine, select: { id: true, transaction_id: true, amount: true, status: true, reason: true, account_last4: true, created_at: true, paid_at: true, raffles: { select: { title: true } } } }),
    prisma.subscriptions.findFirst({ where: { ...mine, ...inForce(new Date()) }, orderBy: { current_period_end: 'desc' }, select: { current_period_end: true, plans: { select: { name: true } } } }),
    loadMovements(id, 1),
    balanceOf(prisma, id),
  ]);

  // Del equipo interesa su trabajo; de quien participa, lo que compró
  const work = person.role === 'participant' ? null : await Promise.all([
    prisma.payment_transactions.count({ where: { reviewed_by: id } }),
    prisma.winner_contacts.count({ where: { actor_id: id } }),
    prisma.audit_logs.findFirst({ where: { actor_id: id }, orderBy: { created_at: 'desc' }, select: { created_at: true } }),
  ]).then(([reviewed, contacts, last]) => ({ reviewed, contacts, lastAt: last?.created_at.toISOString() ?? null }));

  const shown = entryCounts.slice(0, RECENT);
  const ids = shown.map((row) => row.raffle_id);
  const [titles, tickets] = ids.length === 0 ? [[], []] : await Promise.all([
    prisma.raffles.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, status: true } }),
    prisma.raffle_entries.findMany({ where: { ...mine, raffle_id: { in: ids }, voided: false }, select: { raffle_id: true, ticket_number: true, excluded_at: true }, orderBy: { ticket_number: 'asc' }, take: 2000 }),
  ]);
  const raffles = shown.map((row) => {
    const raffle = titles.find((item) => item.id === row.raffle_id);
    return { id: row.raffle_id, title: raffle?.title ?? 'Sorteo', status: raffle?.status ?? '', count: row._count, excluded: tickets.some((ticket) => ticket.raffle_id === row.raffle_id && ticket.excluded_at !== null), tickets: tickets.filter((ticket) => ticket.raffle_id === row.raffle_id).map((ticket) => ticket.ticket_number) };
  });
  const entries = entryCounts.reduce((sum, row) => sum + row._count, 0);

  return {
    ...person, work,
    raffles, rafflesTotal: entryCounts.length, entries,
    paymentsTotal, ...toPlain({ payments, prizes, refunds }), prizesTotal,
    plan: subscription ? toPlain({ name: subscription.plans?.name ?? 'Plan', until: subscription.current_period_end }) : null,
    balance: { cents: balance, movements },
    /** Con historial, la cuenta se suspende en lugar de eliminarse */
    history: paymentsTotal + entries + prizesTotal + movements.total,
  };
}

export type PersonDetail = NonNullable<Awaited<ReturnType<typeof loadPerson>>>;
