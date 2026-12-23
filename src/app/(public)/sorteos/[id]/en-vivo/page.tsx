import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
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
    <div className="mx-auto w-full max-w-3xl space-y-8 px-4 py-10 sm:px-6">
      <Link href={`/sorteos/${raffle.id}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-[color:var(--muted-foreground)] hover:text-[color:var(--foreground)]">
        <ArrowLeft className="size-4" aria-hidden /> Ver el sorteo
      </Link>
      <div>
        <h1 className="text-3xl font-extrabold sm:text-4xl">{raffle.title}</h1>
        <p className="mt-2 text-lg text-[color:var(--muted-foreground)]">{raffle.prize_description}</p>
      </div>
      <LiveDraw raffleId={raffle.id} initial={state} streamUrl={event?.stream_url ?? null} />
    </div>
  );
}
