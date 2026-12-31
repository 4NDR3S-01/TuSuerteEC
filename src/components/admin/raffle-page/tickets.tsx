import { Search, Ticket } from 'lucide-react';
import type { loadRaffleTickets } from '../../../lib/queries/raffle-detail';
import { formatDateTime } from '../../../lib/raffle/labels';
import { Pager } from '../../ops/pager';
import { Badge, Button, EmptyState, inputStyles } from '../../ui/kit';

export function RaffleTicketsView({ data, q }: { data: Awaited<ReturnType<typeof loadRaffleTickets>>; q?: string }) {
  return (
    <div className="space-y-5">
      <form method="get" role="search" className="flex max-w-xl gap-2">
        <input type="hidden" name="ver" value="boletos" />
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Buscar boletos</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[color:var(--muted-foreground)]" aria-hidden />
          <input key={q ?? ''} name="q" type="search" defaultValue={q ?? ''} placeholder="Número o persona" maxLength={100} className={`${inputStyles} pl-10`} />
        </label>
        <Button type="submit" variant="secondary">Buscar</Button>
      </form>
      {data.rows.length === 0 ? (
        <EmptyState icon={Ticket} title={q ? 'Ningún boleto coincide' : 'Todavía no hay boletos'} description={q ? 'Prueba con otro número o nombre.' : 'Aparecen aquí cuando se aprueba un pago o se inscribe a quien tiene un plan.'} />
      ) : (
        <>
          <ul className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)]">
            {data.rows.map((ticket) => (
              <li key={ticket.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3 text-sm">
                <span className="min-w-0">
                  <span className="block font-mono font-bold">#{ticket.number}</span>
                  <span className="[overflow-wrap:anywhere]">{ticket.person}</span>
                </span>
                <span className="flex items-center gap-3 text-[color:var(--muted-foreground)]">
                  {ticket.winner && <Badge tone="success">Ganador</Badge>}
                  {ticket.excluded && <Badge tone="danger">Fuera del sorteo</Badge>}
                  {ticket.source === 'manual_purchase' ? 'Comprado' : 'Por su plan'} · {formatDateTime(ticket.at)}
                </span>
              </li>
            ))}
          </ul>
          <Pager page={data.page} pages={data.pages} total={data.total} params={{ ver: 'boletos', q }} noun={['boleto', 'boletos']} />
        </>
      )}
    </div>
  );
}
