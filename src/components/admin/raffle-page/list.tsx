import Link from 'next/link';
import { Gift } from 'lucide-react';
import { can } from '../../../lib/auth/roles';
import { oneOf, pageParam } from '../../../lib/queries/page';
import { RAFFLE_FILTERS, loadRaffleList, type RaffleFilter } from '../../../lib/queries/raffle-detail';
import { RAFFLE_STATUS } from '../../../lib/raffle/labels';
import { ListFilters } from '../../ops/list-filters';
import { Pager } from '../../ops/pager';
import { StageLine } from '../../ops/stage-line';
import { Badge, EmptyState } from '../../ui/kit';
import { PrizeThumb } from './header';

const LABELS: Record<RaffleFilter, string> = { 'en-curso': 'En curso', borradores: 'Borradores', terminados: 'Terminados', todos: 'Todos' };

/** Lista de sorteos: cada fila lleva a su ficha, donde están las acciones */
export async function RaffleListView({ query, role, basePath }: { query: Record<string, string | undefined>; role: string; basePath: string }) {
  const filters = (Object.keys(RAFFLE_FILTERS) as RaffleFilter[]).filter((key) => key !== 'borradores' || can(role, 'raffles.manage'));
  const state = oneOf(query.estado, filters);
  const data = await loadRaffleList(role, { state, q: query.q, page: pageParam(query.pagina) }, new Date());
  const params = { q: query.q };

  return (
    <div className="space-y-5">
      <ListFilters label="Situación del sorteo" options={filters.map((value) => ({ value, label: LABELS[value], count: data.counts[value] }))} value={state} params={params} search="Título o premio" />
      {data.rows.length === 0 ? (
        <EmptyState icon={Gift} title={query.q ? 'Ningún sorteo coincide' : `No hay sorteos ${state === 'todos' ? '' : `en «${LABELS[state]}»`}`} />
      ) : (
        <>
          <ul className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)]">
            {data.rows.map((raffle) => (
              <li key={raffle.id}>
                <Link href={`${basePath}/${raffle.id}`} className="grid gap-4 px-2 py-4 hover:bg-[color:var(--muted)]/60 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] md:items-center md:gap-8">
                  <span className="flex min-w-0 items-center gap-4">
                    <PrizeThumb imageUrl={raffle.imageUrl} category={raffle.category} className="size-14" />
                    <span className="min-w-0">
                      <span className="block font-semibold [overflow-wrap:anywhere]">{raffle.title}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[color:var(--muted-foreground)]">
                        <Badge tone={RAFFLE_STATUS[raffle.status]?.tone}>{RAFFLE_STATUS[raffle.status]?.label ?? raffle.status}</Badge>
                        {raffle.paused && <Badge tone="danger">En pausa</Badge>}
                        {raffle.sold} {raffle.sold === 1 ? 'vendido' : 'vendidos'}{raffle.goalPercent !== null && ` · ${raffle.goalPercent} % de la meta`}
                      </span>
                    </span>
                  </span>
                  <div className="space-y-2 text-sm">
                    <StageLine info={raffle.stage} compact />
                    <span className="block">{raffle.pendingPayments > 0 && raffle.status === 'active' ? `${raffle.pendingPayments} ${raffle.pendingPayments === 1 ? 'pago' : 'pagos'} por revisar.` : raffle.stage.now}</span>
                    {raffle.stage.next && <span className="block text-xs text-[color:var(--muted-foreground)]">{raffle.stage.next}</span>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <Pager page={data.page} pages={data.pages} total={data.total} params={{ ...params, estado: state }} noun={['sorteo', 'sorteos']} />
        </>
      )}
    </div>
  );
}
