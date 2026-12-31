import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import type { RaffleHeader } from '../../../lib/queries/raffle-detail';
import { prizeCategory } from '../../../lib/raffle/labels';
import { StageLine } from '../../ops/stage-line';
import { ButtonLink } from '../../ui/kit';
import { MoreMenu, PublishButton } from './more-menu';

/** Imagen o icono del premio, igual en la lista y en la ficha */
export function PrizeThumb({ imageUrl, category, className }: { imageUrl: string | null; category: string | null; className: string }) {
  const { icon: Icon } = prizeCategory(category);
  return (
    <span className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[color:var(--muted)] ${className}`}>
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageUrl} alt="" className="size-full object-cover" />
      ) : (
        <Icon className="size-1/2 text-[color:var(--muted-foreground)]" aria-hidden />
      )}
    </span>
  );
}

export function RafflePageHeader({ raffle, listHref, canDraw }: { raffle: RaffleHeader; listHref: string; canDraw: boolean }) {
  const publicHref = ['closed', 'drawn', 'completed'].includes(raffle.status) ? `/resultados/${raffle.id}` : `/sorteos/${raffle.id}`;
  return (
    <header className="space-y-6">
      <Link href={listHref} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-[color:var(--muted-foreground)] hover:text-[color:var(--foreground)]">
        <ArrowLeft className="size-4" aria-hidden /> Todos los sorteos
      </Link>
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <PrizeThumb imageUrl={raffle.imageUrl} category={raffle.category} className="size-16 sm:size-20" />
          <div className="min-w-0">
            <h1 className="text-2xl font-extrabold leading-tight [overflow-wrap:anywhere] sm:text-3xl">{raffle.title}</h1>
            <p className="mt-1 text-sm text-[color:var(--muted-foreground)] [overflow-wrap:anywhere]">{raffle.prize}</p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {raffle.actions.includes('publish') && <PublishButton raffle={{ id: raffle.id, title: raffle.title }} replaces={raffle.replacesFeatured} />}
          {canDraw && raffle.status === 'closed' && <ButtonLink href={`/sorteo/${raffle.id}/ejecutar`} variant="secondary">Pantalla del sorteo</ButtonLink>}
          {raffle.actions.includes('edit') && <ButtonLink href={`/administrador/sorteos/${raffle.id}/editar`} variant="secondary">Editar</ButtonLink>}
          {raffle.status !== 'draft' && <ButtonLink href={publicHref} variant="secondary">Ver página pública</ButtonLink>}
          <MoreMenu raffle={{ id: raffle.id, title: raffle.title, status: raffle.status, ...raffle.dates }} actions={raffle.actions} />
        </div>
      </div>
      <StageLine info={raffle.stage} />
    </header>
  );
}
