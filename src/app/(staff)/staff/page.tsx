import { requirePagePermission } from '@/lib/auth/get-user';
import { formatDate } from '@/lib/format';
import { loadInbox } from '@/lib/ops/inbox';
import { HealthStatus, Inbox, UpcomingList } from '@/components/ops/inbox';
import { SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function StaffHomePage() {
  const user = await requirePagePermission('staff_panel.access', '/staff');
  const now = new Date();
  const inbox = await loadInbox(user, now);

  return (
    <div className="space-y-10">
      <SectionHeader as="h1" title="Hoy" description={inbox.total === 0 ? formatDate(now) : `${formatDate(now)} · ${inbox.total === 1 ? '1 asunto te espera' : `${inbox.total} asuntos te esperan`}`} />
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Inbox data={inbox} now={now} />
        <div className="space-y-8">
          <UpcomingList upcoming={inbox.upcoming} />
          <HealthStatus health={inbox.health} />
          <section>
            <h2 className="mb-2 text-sm font-bold">Al revisar un pago</h2>
            <ul className="space-y-2 border-t border-[color:var(--border)] pt-3 text-sm text-[color:var(--muted-foreground)]">
              <li>Apruébalo solo si el monto y la referencia coinciden con el estado de cuenta.</li>
              <li>No puedes revisar tus propios pagos.</li>
              <li>Al rechazar, indica si el dinero llegó: de eso depende la devolución.</li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
