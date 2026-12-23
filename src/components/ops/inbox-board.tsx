import type { ReactNode } from 'react';
import { loadInbox } from '../../lib/ops/inbox';
import { HealthStatus, Inbox, UpcomingList } from './inbox';

/** Lo pendiente, lo próximo y el estado del sistema. Se carga aparte: si falla, el resto de «Hoy» sigue visible. */
export async function InboxBoard({ user, now, children }: { user: { id: string; role: string }; now: Date; children?: ReactNode }) {
  const inbox = await loadInbox(user, now);
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        {inbox.total > 0 && <p className="text-lg font-bold">{inbox.total === 1 ? '1 asunto te espera' : `${inbox.total} asuntos te esperan`}</p>}
        <Inbox data={inbox} now={now} />
      </div>
      <div className="space-y-8">
        <UpcomingList upcoming={inbox.upcoming} />
        <HealthStatus health={inbox.health} />
        {children}
      </div>
    </div>
  );
}
