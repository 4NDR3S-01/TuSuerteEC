import { inForce } from '@/lib/subscriptions/terms';
import { Plus } from 'lucide-react';
import { requirePagePermission } from '@/lib/auth/get-user';
import { prisma } from '@/lib/db';
import { formatDate, formatPrice } from '@/lib/format';
import { loadNetIncome } from '@/lib/queries/reports';
import { Block } from '@/components/ops/block';
import { InboxBoard } from '@/components/ops/inbox-board';
import { ButtonLink, SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function AdminHomePage() {
  const user = await requirePagePermission('admin_panel.access', '/administrador');
  const now = new Date();

  return (
    <div className="space-y-10">
      <SectionHeader
        as="h1"
        title="Hoy"
        description={formatDate(now)}
        action={<ButtonLink href="/administrador/sorteos/nuevo" variant="secondary"><Plus aria-hidden /> Nuevo sorteo</ButtonLink>}
      />
      <Block><InboxBoard user={user} now={now} /></Block>
      <section aria-labelledby="cifras">
        <h2 id="cifras" className="mb-2 text-sm font-bold">El negocio, últimos 30 días</h2>
        <Block><Figures now={now} /></Block>
      </section>
    </div>
  );
}

async function Figures({ now }: { now: Date }) {
  const since = new Date(now.getTime() - 30 * 86_400_000);
  const [income, participants, newParticipants, plans, selling] = await Promise.all([
    loadNetIncome(since),
    prisma.profiles.count({ where: { role: 'participant' } }),
    prisma.profiles.count({ where: { role: 'participant', created_at: { gte: since } } }),
    prisma.subscriptions.count({ where: { ...inForce(now) } }),
    prisma.raffles.count({ where: { status: 'active' } }),
  ]);
  return (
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
  );
}
