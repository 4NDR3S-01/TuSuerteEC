import { ScrollText } from 'lucide-react';
import type { HistoryRow } from '../../../lib/queries/raffle-detail';
import type { Page } from '../../../lib/queries/page';
import { formatDateTime } from '../../../lib/raffle/labels';
import { Pager } from '../../ops/pager';
import { EmptyState } from '../../ui/kit';

export function RaffleHistoryView({ data }: { data: Page<HistoryRow> }) {
  if (data.rows.length === 0) return <EmptyState icon={ScrollText} title="Todavía no hay movimientos" />;
  return (
    <div className="space-y-5">
      <ol className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)]">
        {data.rows.map((row) => (
          <li key={row.id} className="flex flex-col gap-0.5 py-3 text-sm sm:flex-row sm:gap-6">
            <time dateTime={row.at} className="shrink-0 text-[color:var(--muted-foreground)] sm:w-56">{formatDateTime(row.at)}</time>
            <span className="[overflow-wrap:anywhere]">{row.text}</span>
          </li>
        ))}
      </ol>
      <Pager page={data.page} pages={data.pages} total={data.total} params={{ ver: 'historial' }} noun={['movimiento', 'movimientos']} />
    </div>
  );
}
