import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { requirePagePermission } from '@/lib/auth/get-user';
import { prisma, toPlain } from '@/lib/db';
import { isUuid } from '@/lib/queries/page';
import { featuredRaffles } from '@/lib/raffle/featured';
import { toRaffleForm } from '@/lib/raffle/form';
import { raffleAudience } from '@/lib/raffle/cancel';
import { inProgress } from '@/lib/payments/purchase';
import { getRaffleSettings } from '@/lib/settings';
import { RaffleEditForm } from '@/components/admin/raffle-form/edit-form';

export const dynamic = 'force-dynamic';

export default async function EditRafflePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePagePermission('raffles.manage', `/administrador/sorteos/${id}/editar`);
  const raffle = isUuid(id) ? await prisma.raffles.findUnique({ where: { id }, include: { photos: { orderBy: { position: 'asc' } } } }) : null;
  if (!raffle) notFound();
  if (raffle.status === 'canceled') redirect(`/administrador/sorteos/${id}`);
  const [settings, entries, sold, payments, audience, featured] = await Promise.all([
    getRaffleSettings(),
    prisma.raffle_entries.count({ where: { raffle_id: id } }),
    prisma.raffle_entries.count({ where: { raffle_id: id, entry_source: 'manual_purchase' } }),
    prisma.payment_transactions.count({ where: { raffle_id: id, OR: [{ status: { in: ['approved', 'completed'] } }, ...inProgress(new Date()).OR] } }),
    prisma.$transaction((tx) => raffleAudience(tx, id)),
    featuredRaffles(id),
  ]);
  return (
    <div className="space-y-6">
      <Link href={`/administrador/sorteos/${id}`} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-[color:var(--muted-foreground)] hover:text-[color:var(--foreground)]"><ArrowLeft className="size-4" aria-hidden /> Volver al sorteo</Link>
      <h1 className="text-2xl font-extrabold [overflow-wrap:anywhere] sm:text-3xl">Editar «{raffle.title}»</h1>
      <RaffleEditForm
        key={raffle.updated_at.toISOString()}
        raffle={{ id, status: raffle.status, version: raffle.updated_at.toISOString(), hasParticipants: entries + payments > 0, ticketsSold: sold, ticketsOnlyGoal: raffle.min_amount_cents === null, audience: audience.length }}
        featured={featured}
        initial={toRaffleForm(toPlain(raffle))}
        deadlines={{ reviewHours: raffle.review_hours ?? settings.reviewHours, postponeDays: raffle.postpone_days ?? settings.postponeDays, claimDays: raffle.claim_days ?? settings.claimDays }}
      />
    </div>
  );
}
