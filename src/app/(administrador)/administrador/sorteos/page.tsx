import { prisma, toPlain } from '../../../../lib/db';
import { requirePagePermission } from '../../../../lib/auth/get-user';
import { RafflesTable } from '../../../../components/admin/raffles-table';

export const dynamic = 'force-dynamic';

type PageProps = { searchParams?: Promise<{ crear?: string }> };

export default async function AdminRafflesPage({ searchParams }: PageProps) {
  await requirePagePermission('raffles.manage', '/administrador/sorteos');

  const raffles = await prisma.raffles.findMany({
    select: {
      id: true, title: true, description: true, prize_description: true, prize_category: true, image_url: true,
      start_date: true, end_date: true, draw_date: true, status: true, entry_mode: true, total_winners: true,
      max_entries_per_user: true, is_trending: true, ticket_price: true, terms: true, draw_commitment: true, created_at: true, updated_at: true,
      min_tickets: true, prize_cost: true, extra_costs: true, postponed_count: true, automation_paused_at: true, pause_reason: true, cancel_reason: true,
      _count: { select: { raffle_entries: true, payment_transactions: { where: { status: 'pending' } } } },
    },
    orderBy: { created_at: 'desc' },
  });
  const sold = await prisma.raffle_entries.groupBy({ by: ['raffle_id'], where: { entry_source: 'manual_purchase' }, _count: true });
  const soldById = new Map(sold.map((row) => [row.raffle_id, row._count]));

  return <RafflesTable initialRaffles={toPlain(raffles).map((raffle) => ({ ...raffle, tickets_sold: soldById.get(raffle.id) ?? 0 }))} openCreate={(await searchParams)?.crear === 'true'} />;
}
