import Link from 'next/link';
import { formatDateTime, formatPrice } from '../../lib/format';
import type { BalanceMovement } from '../../lib/queries/balance';

/** Movimientos de saldo, con lo que quedó después de cada uno */
export function MovementList({ rows, paymentHref }: { rows: BalanceMovement[]; paymentHref: (id: string) => string }) {
  return (
    <ul className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)] text-sm">
      {rows.map((row) => (
        <li key={row.id} className="flex items-start justify-between gap-4 py-3">
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {row.paymentId ? <Link href={paymentHref(row.paymentId)} className="font-semibold underline">{row.text}</Link> : <span className="font-semibold">{row.text}</span>}
            <span className="block text-[color:var(--muted-foreground)]">{formatDateTime(row.at)}</span>
          </span>
          <span className="shrink-0 text-right tabular-nums">
            <span className={row.cents > 0 ? 'font-bold text-[color:var(--success)]' : 'font-bold'}>{row.cents > 0 ? '+' : '−'}{formatPrice(Math.abs(row.cents) / 100)}</span>
            <span className="block text-[color:var(--muted-foreground)]">Quedó {formatPrice(row.after / 100)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
