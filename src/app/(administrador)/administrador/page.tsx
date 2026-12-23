import { Plus } from 'lucide-react';
import { requirePagePermission } from '@/lib/auth/get-user';
import { prisma } from '@/lib/db';
import { formatDate, formatPrice } from '@/lib/format';
import { loadInbox } from '@/lib/ops/inbox';
import { loadNetIncome } from '@/lib/queries/reports';
import { HealthStatus, Inbox, UpcomingList } from '@/components/ops/inbox';
import { ButtonLink, SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function AdminHomePage() {
  const user = await requirePagePermission('admin_panel.access', '/administrador');
  const now = new Date();
  const since = new Date(now.getTime() - 30 * 86_400_000);
  const [inbox, income, participants, newParticipants, plans, selling] = await Promise.all([
    loadInbox(user, now),
    loadNetIncome(since),
    prisma.profiles.count({ where: { role: 'participant' } }),
    prisma.profiles.count({ where: { role: 'participant', created_at: { gte: since } } }),
    prisma.subscriptions.count({ where: { status: 'active', current_period_end: { gt: now } } }),
    prisma.raffles.count({ where: { status: 'active' } }),
  ]);

  return (
    <div className="space-y-10">
      <SectionHeader
        as="h1"
        title="Hoy"
        description={inbox.total === 0 ? formatDate(now) : `${formatDate(now)} · ${inbox.total === 1 ? '1 asunto te espera' : `${inbox.total} asuntos te esperan`}`}
        action={<ButtonLink href="/administrador/sorteos/nuevo" variant="secondary"><Plus aria-hidden /> Nuevo sorteo</ButtonLink>}
      />
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Inbox data={inbox} now={now} />
        <div className="space-y-8">
          <UpcomingList upcoming={inbox.upcoming} />
          <HealthStatus health={inbox.health} />
        </div>
      </div>
      <section aria-labelledby="cifras">
        <h2 id="cifras" className="mb-2 text-sm font-bold">El negocio, últimos 30 días</h2>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-5 border-t border-[color:var(--border)] pt-4 sm:grid-cols-4">
          {[
            ['Ingresos netos', formatPrice(income), 'Recibido menos devuelto'],
            ['Participantes', String(participants), `${newParticipants} nuevos`],
            ['Planes activos', String(plans), 'Vigentes hoy'],
            ['Sorteos en venta', String(selling), 'Abiertos hoy'],
          ].map(([label, value, hint]) => (
            <div key={label}>
              <dt className="text-sm text-[color:var(--muted-foreground)]">{label}</dt>
              <dd className="font-display text-2xl font-extrabold tabular-nums">{value}</dd>
              <dd className="text-xs text-[color:var(--muted-foreground)]">{hint}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
