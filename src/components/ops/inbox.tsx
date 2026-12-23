import Link from 'next/link';
import { AlertTriangle, CheckCircle2, ChevronRight, CircleAlert } from 'lucide-react';
import { formatDateTime, timeAgo } from '../../lib/format';
import type { InboxData, InboxItem, InboxLevel } from '../../lib/ops/inbox';
import { cn } from '../../lib/utils';
import { ButtonLink } from '../ui/kit';

const LEVELS: Array<{ key: InboxLevel; label: string; className: string }> = [
  { key: 'urgent', label: 'Urgente', className: 'text-[color:var(--danger)]' },
  { key: 'today', label: 'Para hoy', className: 'text-[color:var(--warning)]' },
  { key: 'later', label: 'Cuando puedas', className: 'text-[color:var(--muted-foreground)]' },
];
const VISIBLE = 8;

function Row({ item, now, primary }: { item: InboxItem; now: Date; primary: boolean }) {
  return (
    <li className="flex flex-col gap-3 border-t border-[color:var(--border)] py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="font-semibold [overflow-wrap:anywhere]">{item.title}</p>
        <p className="text-sm text-[color:var(--muted-foreground)]">
          {item.detail}{item.since && <span className="whitespace-nowrap"> · {timeAgo(item.since, now)}</span>}
        </p>
      </div>
      <ButtonLink href={item.href} variant={primary ? 'primary' : 'secondary'} className="shrink-0" aria-label={`${item.action}: ${item.title}`}>{item.action}</ButtonLink>
    </li>
  );
}

/** Lo que esta persona debe resolver, por urgencia */
export function Inbox({ data, now }: { data: InboxData; now: Date }) {
  if (data.total === 0) {
    const next = data.upcoming[0];
    return (
      <div className="flex items-start gap-3 border-y border-[color:var(--border)] py-6">
        <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-[color:var(--success)]" aria-hidden />
        <div>
          <p className="font-semibold">Todo al día</p>
          <p className="text-sm text-[color:var(--muted-foreground)]">
            {next ? `Lo próximo: ${next.text.charAt(0).toLowerCase()}${next.text.slice(1)}, el ${formatDateTime(next.at)}.` : 'No hay nada pendiente ni programado.'}
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      {LEVELS.map((level) => {
        const items = data.items.filter((item) => item.level === level.key);
        if (items.length === 0) return null;
        const row = (item: InboxItem) => <Row key={item.id} item={item} now={now} primary={item === data.items[0]} />;
        return (
          <section key={level.key} aria-label={level.label}>
            <h2 className={cn('mb-2 flex items-center gap-2 text-sm font-bold', level.className)}>
              {level.key === 'urgent' && <CircleAlert className="size-4" aria-hidden />}{level.label}
              <span className="font-medium tabular-nums">{items.length}</span>
            </h2>
            <ul>{items.slice(0, VISIBLE).map(row)}</ul>
            {items.length > VISIBLE && (
              <details className="border-t border-[color:var(--border)]">
                <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Ver {items.length - VISIBLE} más</summary>
                <ul>{items.slice(VISIBLE).map(row)}</ul>
              </details>
            )}
          </section>
        );
      })}
    </div>
  );
}

export function UpcomingList({ upcoming }: { upcoming: InboxData['upcoming'] }) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-bold">Lo hará el sistema</h2>
      {upcoming.length === 0 ? (
        <p className="border-t border-[color:var(--border)] py-4 text-sm text-[color:var(--muted-foreground)]">No hay cierres ni sorteos programados.</p>
      ) : (
        <ul>
          {upcoming.map((event) => (
            <li key={event.id} className="border-t border-[color:var(--border)]">
              <Link href={event.href} className="flex min-h-11 items-center justify-between gap-3 py-3 text-sm hover:text-[color:var(--accent-text)]">
                <span className="min-w-0">
                  <span className="block font-medium [overflow-wrap:anywhere]">{event.text}</span>
                  <span className="text-[color:var(--muted-foreground)]">{formatDateTime(event.at)}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-[color:var(--muted-foreground)]" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function HealthStatus({ health }: { health: InboxData['health'] }) {
  const Icon = health.ok ? CheckCircle2 : AlertTriangle;
  return (
    <section id="estado" className="scroll-mt-20">
      <h2 className="mb-2 text-sm font-bold">Estado del sistema</h2>
      <details open={!health.ok} className="border-t border-[color:var(--border)] text-sm">
        <summary className="flex min-h-11 cursor-pointer items-center gap-2 py-3 font-medium">
          <Icon className={cn('size-5 shrink-0', health.ok ? 'text-[color:var(--success)]' : 'text-[color:var(--warning)]')} aria-hidden />
          {health.ok ? 'Todo funciona' : 'Hay algo por revisar'}
        </summary>
        <ul className="space-y-2 pb-3">
          {health.checks.map((check) => (
            <li key={check.id} className="flex gap-2">
              <span className={cn('w-20 shrink-0 font-semibold', check.ok ? 'text-[color:var(--success)]' : 'text-[color:var(--danger)]')}>{check.ok ? 'Bien' : 'Revisar'}</span>
              <span>{check.text} {!check.ok && check.href && !check.href.includes('#') && <Link href={check.href} className="font-semibold underline">Abrir</Link>}</span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
