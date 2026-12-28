import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LiveDraw } from '../../../../../components/raffles/live-draw';
import { prisma } from '../../../../../lib/db';
import { getPublicRaffle, loadLiveState } from '../../../../../lib/queries/public';

type PageProps = { params: Promise<{ id: string }> };

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const raffle = await getPublicRaffle((await params).id);
  if (!raffle) return { title: 'Sorteo no encontrado' };
  return { title: `Sorteo en vivo: ${raffle.title}`, description: `Sigue en directo el sorteo de ${raffle.prize_description}.`, alternates: { canonical: `/sorteos/${raffle.id}/en-vivo` } };
}

export default async function LiveDrawPage({ params }: PageProps) {
  const { id } = await params;
  const [raffle, state] = await Promise.all([getPublicRaffle(id), loadLiveState(id, new Date())]);
  if (!raffle || !state) notFound();

  const event = await prisma.live_events.findFirst({
    where: { raffle_id: raffle.id, is_visible: true, stream_url: { not: null } },
    orderBy: { start_at: 'desc' },
    select: { stream_url: true },
  });

  return <LiveDraw raffleId={raffle.id} title={raffle.title} prize={raffle.prize_description} places={raffle.total_winners} initial={state} streamUrl={event?.stream_url ?? null} />;
}
