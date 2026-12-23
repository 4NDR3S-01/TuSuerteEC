import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageBand } from '../../../../../components/layout/page-band';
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

  return (
    <>
      <PageBand color="night" title={raffle.title} description={raffle.prize_description} back={{ href: `/sorteos/${raffle.id}`, label: 'Ver el sorteo' }} overlap />
      <div className="mx-auto -mt-24 w-full max-w-7xl px-4 pb-16 sm:-mt-28 sm:px-8 sm:pb-24">
        <LiveDraw raffleId={raffle.id} initial={state} streamUrl={event?.stream_url ?? null} />
      </div>
    </>
  );
}
