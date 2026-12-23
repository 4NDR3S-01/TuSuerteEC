import { notFound } from 'next/navigation';
import { can } from '../../../lib/auth/roles';
import { isUuid, pageParam } from '../../../lib/queries/page';
import { loadRaffleHeader, loadRaffleHistory, loadRaffleSummary, loadRaffleTickets, type RaffleTab } from '../../../lib/queries/raffle-detail';
import { Block } from '../../ops/block';
import { PaymentsView, RefundsView, WinnersView } from '../../ops/list-views';
import { DetailTabs } from '../../ops/section-tabs';
import { RafflePageHeader } from './header';
import { RaffleHistoryView } from './history';
import { RaffleSummaryView } from './summary';
import { RaffleTicketsView } from './tickets';

type Query = Record<string, string | undefined>;
type Props = { id: string; user: { id: string; role: string }; query: Query; /** `/administrador/sorteos` o `/staff/sorteos` */ basePath: string };

/** Ficha del sorteo: la misma para administración y staff, con lo que cada rol puede ver */
export async function RafflePage({ id, user, query, basePath }: Props) {
  const raffle = await loadRaffleHeader(id, user.role, new Date());
  if (!raffle) notFound();

  // Una pestaña que no corresponde a este rol muestra Resumen sin cargar sus datos
  const tab: RaffleTab = raffle.tabs.find((item) => item.key === query.ver)?.key ?? 'resumen';
  const hrefOf = (key: RaffleTab) => `${basePath}/${id}${key === 'resumen' ? '' : `?ver=${key}`}`;
  const listQuery = { ...query, ver: tab };

  return (
    <div className="space-y-8">
      <RafflePageHeader raffle={raffle} listHref={basePath} canDraw={can(user.role, 'raffles.draw')} />
      <DetailTabs label={`Secciones de ${raffle.title}`} tabs={raffle.tabs.map(({ key, ...item }) => ({ ...item, href: hrefOf(key) }))} activeHref={hrefOf(tab)} />
      <Block key={JSON.stringify(listQuery)}>
        {tab === 'resumen' && <SummaryTab id={id} role={user.role} eventsHref={`${basePath}/transmisiones`} />}
        {tab === 'pagos' && <PaymentsView query={listQuery} user={user} raffleId={id} />}
        {tab === 'boletos' && <TicketsTab id={id} query={query} />}
        {tab === 'ganadores' && <WinnersView query={listQuery} user={user} raffleId={id} />}
        {tab === 'devoluciones' && <RefundsView query={listQuery} user={user} raffleId={id} />}
        {tab === 'historial' && <HistoryTab id={id} query={query} />}
      </Block>
    </div>
  );
}

async function SummaryTab({ id, role, eventsHref }: { id: string; role: string; eventsHref: string }) {
  const summary = isUuid(id) ? await loadRaffleSummary(id, role) : null;
  return summary && <RaffleSummaryView summary={summary} eventsHref={eventsHref} />;
}

async function TicketsTab({ id, query }: { id: string; query: Query }) {
  return <RaffleTicketsView data={await loadRaffleTickets(id, { q: query.q, page: pageParam(query.pagina) })} q={query.q} />;
}

async function HistoryTab({ id, query }: { id: string; query: Query }) {
  return <RaffleHistoryView data={await loadRaffleHistory(id, pageParam(query.pagina))} />;
}
