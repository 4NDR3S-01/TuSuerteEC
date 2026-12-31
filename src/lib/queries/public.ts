import 'server-only';

import { Prisma } from '@prisma/client';
import { prisma, toPlain } from '../db';
import { goalPercent } from '../raffle/goal';
import { pickFeatured, publicState } from '../raffle/public-state';
import { abbreviateName, ENTRY_MODES, PRIZE_CATEGORIES } from '../raffle/labels';
import type { LiveState } from '../raffle/live';
import { getRaffleSettings } from '../settings';
import { searchTerm } from './page';

/** Campos públicos de un sorteo (nunca incluye semillas secretas ni datos internos) */
const PUBLIC_RAFFLE_SELECT = {
  id: true,
  title: true,
  description: true,
  prize_description: true,
  prize_category: true,
  image_url: true,
  cash_amount: true,
  photos: { orderBy: { position: 'asc' }, select: { url: true, caption: true, width: true, height: true, transparent: true } },
  status: true,
  entry_mode: true,
  ticket_price: true,
  total_winners: true,
  max_entries_per_user: true,
  postponed_count: true,
  postpone_days: true,
  cancel_reason: true,
  automation_paused_at: true,
  start_date: true,
  end_date: true,
  draw_date: true,
  is_trending: true,
  terms: true,
  draw_commitment: true,
  entries_hash: true,
  draw_algorithm: true,
  closed_at: true,
  drawn_at: true,
  created_at: true,
  _count: { select: { raffle_entries: { where: { excluded_at: null } } } },
} satisfies Prisma.rafflesSelect;

/** Estados que el público puede ver (los borradores son internos) */
export const PUBLIC_STATUSES = ['active', 'verifying', 'closed', 'drawn', 'completed', 'canceled'];

/** Lo que hace falta para calcular el avance; `toPublic` no deja salir la meta */
const QUERY_SELECT = { ...PUBLIC_RAFFLE_SELECT, min_tickets: true } satisfies Prisma.rafflesSelect;
type QueryRow = Prisma.rafflesGetPayload<{ select: typeof QUERY_SELECT }>;

/**
 * Durante la venta el público solo ve el porcentaje de la meta: con la cantidad de boletos podría deducirla.
 * La cantidad se publica al cerrar, junto con la lista.
 */
async function toPublic(rows: QueryRow[]) {
  const selling = (row: QueryRow) => ['active', 'verifying'].includes(row.status);
  const withGoal = rows.filter((row) => selling(row) && row.min_tickets && row.entry_mode !== 'subscribers_only').map((row) => row.id);
  const [sold, settings] = await Promise.all([
    prisma.raffle_entries.groupBy({ by: ['raffle_id'], where: { raffle_id: { in: withGoal }, entry_source: 'manual_purchase', excluded_at: null }, _count: true }),
    getRaffleSettings(),
  ]);
  const soldById = new Map(sold.map((row) => [row.raffle_id, row._count]));

  return rows.map((row) => {
    const { _count, min_tickets, ...raffle } = row;
    return {
      ...toPlain(raffle),
      postpone_days: raffle.postpone_days ?? settings.postponeDays,
      goal_percent: withGoal.includes(row.id) ? goalPercent(soldById.get(row.id) ?? 0, min_tickets) : null,
      entries_count: ['closed', 'drawn', 'completed'].includes(row.status) ? _count.raffle_entries : null,
    };
  });
}

export type PublicRaffleFilters = {
  q?: string;
  category?: string;
  mode?: string;
  sort?: 'closing' | 'newest' | 'price_asc' | 'price_desc';
  status?: 'open' | 'finished';
};

/** Los filtros que pide la dirección: lo que no se reconoce no filtra */
export function raffleFilters({ q, category = '', mode = '', sort }: Record<string, string | undefined>): PublicRaffleFilters {
  return {
    q: searchTerm(q) ?? undefined,
    category: Object.hasOwn(PRIZE_CATEGORIES, category) ? category : undefined,
    mode: Object.hasOwn(ENTRY_MODES, mode) ? mode : undefined,
    sort: (['closing', 'newest', 'price_asc', 'price_desc'] as const).find((value) => value === sort),
  };
}

export async function listPublicRaffles(filters: PublicRaffleFilters = {}, take = 24) {
  const now = new Date();
  const where: Prisma.rafflesWhereInput =
    filters.status === 'finished'
      ? { status: { in: ['drawn', 'completed'] } }
      : { status: 'active', OR: [{ end_date: null }, { end_date: { gt: now } }] };

  const q = searchTerm(filters.q);
  if (q) {
    where.AND = [
      {
        OR: [
          { title: { contains: q, mode: 'insensitive' } },
          { prize_description: { contains: q, mode: 'insensitive' } },
        ],
      },
    ];
  }
  if (filters.category) where.prize_category = filters.category;
  if (filters.mode) where.entry_mode = filters.mode;

  const orderBy: Prisma.rafflesOrderByWithRelationInput[] =
    filters.sort === 'newest'
      ? [{ created_at: 'desc' }]
      : filters.sort === 'price_asc'
        ? [{ ticket_price: { sort: 'asc', nulls: 'last' } }]
        : filters.sort === 'price_desc'
          ? [{ ticket_price: { sort: 'desc', nulls: 'last' } }]
          : filters.status === 'finished'
            ? [{ drawn_at: 'desc' }]
            : [{ is_trending: 'desc' }, { end_date: 'asc' }];

  const raffles = await prisma.raffles.findMany({ where, select: QUERY_SELECT, orderBy, take });
  return toPublic(raffles);
}

export async function getPublicRaffle(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const raffle = await prisma.raffles.findFirst({ where: { id, status: { in: PUBLIC_STATUSES } }, select: QUERY_SELECT });
  if (!raffle) return null;
  return (await toPublic([raffle]))[0];
}

export type PublicRaffle = NonNullable<Awaited<ReturnType<typeof getPublicRaffle>>>;

/**
 * Sorteos de la portada: solo los abiertos o por abrir (según `publicState`), sin pausa y con cierre futuro.
 * El destacado se elige primero (abierto antes que por abrir; entre por abrir, el que abre antes) y el límite se aplica a los demás.
 */
export async function loadHomeRaffles(now: Date): Promise<{ featured: PublicRaffle | null; others: PublicRaffle[] }> {
  const rows = await prisma.raffles.findMany({
    where: { status: 'active', automation_paused_at: null, OR: [{ end_date: null }, { end_date: { gt: now } }] },
    select: QUERY_SELECT,
    orderBy: [{ is_trending: 'desc' }, { end_date: 'asc' }],
  });
  // Un activo con la fecha del sorteo ya pasada (y sin cierre) no es abierto ni por abrir
  const raffles = (await toPublic(rows)).filter((raffle) => ['open', 'upcoming'].includes(publicState(raffle, now).key));
  const featured = pickFeatured(raffles, now);
  return { featured, others: raffles.filter((raffle) => raffle !== featured).slice(0, 6) };
}

/** Estado para la página en vivo; los ganadores solo existen en la base después del sorteo */
export async function loadLiveState(raffleId: string, now: Date): Promise<LiveState | null> {
  const raffle = await getPublicRaffle(raffleId);
  if (!raffle) return null;

  const drawn = ['drawn', 'completed'].includes(raffle.status);
  const winners = drawn
    ? await prisma.winners.findMany({
        where: { raffle_id: raffleId, status: { not: 'forfeited' } },
        orderBy: { prize_position: 'asc' },
        select: { prize_position: true, raffle_entries: { select: { ticket_number: true } }, profiles: { select: { full_name: true } } },
      })
    : [];

  return {
    status: raffle.status,
    serverNow: now.toISOString(),
    drawDate: raffle.draw_date,
    commitment: raffle.draw_commitment,
    paused: Boolean(raffle.automation_paused_at),
    ticketCount: raffle.entries_count,
    winners: winners.map((winner) => ({
      position: winner.prize_position ?? 1,
      ticket: winner.raffle_entries?.ticket_number ?? '',
      name: abbreviateName(winner.profiles.full_name),
    })),
  };
}

/** Indicadores reales para la portada (solo se muestran si son mayores que cero) */
export async function getPublicStats() {
  const [openRaffles, drawnRaffles, deliveredPrizes] = await Promise.all([
    prisma.raffles.count({ where: { status: 'active' } }),
    prisma.raffles.count({ where: { status: { in: ['drawn', 'completed'] } } }),
    prisma.winners.count({ where: { status: 'prize_delivered' } }),
  ]);
  return { openRaffles, drawnRaffles, deliveredPrizes };
}
