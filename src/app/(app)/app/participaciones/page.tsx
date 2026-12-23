import { Ticket } from 'lucide-react';
import { requirePageUser } from '@/lib/auth/get-user';
import { pageParam, readParams, type SearchParams } from '@/lib/queries/page';
import { PARTICIPATION_VIEWS, loadParticipations, type ParticipationView } from '@/lib/queries/participations';
import { ParticipationCard } from '@/components/app/participation-card';
import { ListFilters } from '@/components/ops/list-filters';
import { Pager } from '@/components/ops/pager';
import { ButtonLink, EmptyState, SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

const LABELS: Record<ParticipationView, string> = { 'en-juego': 'En juego', terminados: 'Terminados' };

export default async function ParticipationsPage({ searchParams }: { searchParams?: SearchParams }) {
  const user = await requirePageUser('/app/participaciones');
  const query = await readParams(searchParams);
  const now = new Date();
  const page = pageParam(query.pagina);
  const asked = PARTICIPATION_VIEWS.find((view) => view === query.estado);
  const [playing, finished] = await Promise.all([loadParticipations(user.id, 'en-juego', asked === 'terminados' ? 1 : page, now), loadParticipations(user.id, 'terminados', asked === 'terminados' ? page : 1, now)]);
  // Sin elegir pestaña, se abre la que tiene algo que mostrar
  const view = asked ?? (playing.total === 0 && finished.total > 0 ? 'terminados' : 'en-juego');
  const data = view === 'en-juego' ? playing : finished;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <SectionHeader as="h1" title="Mis participaciones" description="Tus boletos, tus pagos y el resultado de cada sorteo. Los pagos de planes están en Planes." />
      <ListFilters label="Mis sorteos" options={PARTICIPATION_VIEWS.map((value) => ({ value, label: LABELS[value], count: value === 'en-juego' ? playing.total : finished.total }))} value={view} params={{}} />
      {data.rows.length === 0 ? (
        <EmptyState icon={Ticket} title={view === 'en-juego' ? 'No participas en ningún sorteo abierto' : 'Todavía no tienes sorteos terminados'} description={view === 'en-juego' ? 'Elige un sorteo y compra tus boletos en minutos.' : 'Aquí quedarán los resultados de los sorteos en los que participes.'} action={<ButtonLink href="/app/sorteos">Ver sorteos</ButtonLink>} />
      ) : (
        <>
          <div className="space-y-5">{data.rows.map((item) => <ParticipationCard key={item.id} item={item} />)}</div>
          <Pager page={data.page} pages={data.pages} total={data.total} params={{ estado: view }} noun={['sorteo', 'sorteos']} />
        </>
      )}
    </div>
  );
}
