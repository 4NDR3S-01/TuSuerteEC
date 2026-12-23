import Link from 'next/link';
import { requirePagePermission } from '../../../../lib/auth/get-user';
import { prisma } from '../../../../lib/db';
import { loadMonthlyReport } from '../../../../lib/queries/reports';
import { formatPrice } from '../../../../lib/raffle/labels';
import { Card, SectionHeader } from '../../../../components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function AdminReportsPage() {
  await requirePagePermission('reports.view', '/administrador/reportes');

  // Agregaciones en la base de datos (no se cargan filas individuales)
  const [months, funnel, topRaffles, discounts, referrals, owed] = await Promise.all([
    loadMonthlyReport(),
    prisma.payment_transactions.groupBy({ by: ['status'], _count: true, _sum: { amount: true } }),
    prisma.raffles.findMany({
      where: { status: { not: 'draft' } },
      orderBy: { raffle_entries: { _count: 'desc' } },
      take: 8,
      select: {
        id: true,
        title: true,
        status: true,
        _count: { select: { raffle_entries: true } },
        payment_transactions: { where: { status: { in: ['approved', 'completed'] } }, select: { amount: true, refund: { select: { status: true } } } },
      },
    }),
    prisma.discount_redemptions.aggregate({ where: { status: 'confirmed' }, _count: true, _sum: { amount: true } }),
    Promise.all([prisma.profiles.count({ where: { referred_by: { not: null } } }), prisma.referral_rewards.count()]),
    prisma.refunds.aggregate({ where: { status: { in: ['requested', 'ready'] } }, _count: true, _sum: { amount: true } }),
  ]);

  const byStatus = Object.fromEntries(funnel.map((row) => [row.status, row]));
  const reviewed = (byStatus.approved?._count ?? 0) + (byStatus.completed?._count ?? 0) + (byStatus.rejected?._count ?? 0);
  const approvalRate = reviewed ? Math.round((((byStatus.approved?._count ?? 0) + (byStatus.completed?._count ?? 0)) / reviewed) * 100) : null;
  const maxRevenue = Math.max(1, ...months.map((row) => row.received));

  return (
    <div className="space-y-8">
      <SectionHeader as="h1" title="Reportes" description="Datos agregados de los últimos seis meses. El dinero recibido incluye pagos verificados y los que llegaron pero se van a devolver." />

      <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {[
          ['Pagos en revisión', String(byStatus.pending?._count ?? 0)],
          ['Tasa de aprobación', approvalRate === null ? '—' : `${approvalRate}%`],
          ['Devoluciones por pagar', `${formatPrice(owed._sum.amount ?? 0)} (${owed._count})`],
          ['Descuentos otorgados', `${formatPrice(discounts._sum.amount ?? 0)} (${discounts._count})`],
          ['Referidos con recompensa', `${referrals[1]} de ${referrals[0]}`],
        ].map(([label, value]) => (
          <Card key={label} className="p-5">
            <dd className="font-display text-2xl font-extrabold tabular-nums">{value}</dd>
            <dt className="text-sm text-[color:var(--muted-foreground)]">{label}</dt>
          </Card>
        ))}
      </dl>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Evolución mensual</h2>
        <Card className="overflow-x-auto p-5">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="text-left text-xs uppercase tracking-wider text-[color:var(--muted-foreground)]">
              <tr>
                <th scope="col" className="pb-3">Mes</th>
                <th scope="col" className="pb-3">Dinero recibido</th>
                <th scope="col" className="pb-3 text-right">Devuelto</th>
                <th scope="col" className="pb-3 text-right">Neto</th>
                <th scope="col" className="pb-3 text-right">Pagos aprobados</th>
                <th scope="col" className="pb-3 text-right">Boletos emitidos</th>
                <th scope="col" className="pb-3 text-right">Registros</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--border)]">
              {months.map((row) => (
                  <tr key={row.month.toISOString()}>
                    <td className="py-3 font-medium capitalize">{row.month.toLocaleDateString('es-EC', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</td>
                    <td className="py-3">
                      <div className="flex items-center gap-3">
                        <div className="h-2 w-40 overflow-hidden rounded-full bg-[color:var(--muted)]" aria-hidden>
                          <div className="h-full rounded-full bg-[color:var(--accent)]" style={{ width: `${(row.received / maxRevenue) * 100}%` }} />
                        </div>
                        <span className="tabular-nums">{formatPrice(row.received)}</span>
                      </div>
                    </td>
                    <td className="py-3 text-right tabular-nums">{formatPrice(row.refunded)}</td>
                    <td className="py-3 text-right font-semibold tabular-nums">{formatPrice(row.net)}</td>
                    <td className="py-3 text-right tabular-nums">{row.approved}</td>
                    <td className="py-3 text-right tabular-nums">{row.tickets}</td>
                    <td className="py-3 text-right tabular-nums">{row.signups}</td>
                  </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Sorteos con más participación</h2>
        <Card className="divide-y divide-[color:var(--border)]">
          {topRaffles.length === 0 && <p className="p-4 text-sm text-[color:var(--muted-foreground)]">Aún no hay sorteos publicados.</p>}
          {topRaffles.map((raffle) => (
            <div key={raffle.id} className="flex items-center justify-between gap-3 p-4 text-sm">
              <Link href={`/sorteos/${raffle.id}`} className="truncate font-semibold hover:text-[color:var(--accent)]">{raffle.title}</Link>
              <span className="shrink-0 text-[color:var(--muted-foreground)]">
                {raffle._count.raffle_entries} boletos · {formatPrice(raffle.payment_transactions.reduce((sum, payment) => sum + (payment.refund?.status === 'paid' ? 0 : payment.amount), 0))}
              </span>
            </div>
          ))}
        </Card>
      </section>
    </div>
  );
}
