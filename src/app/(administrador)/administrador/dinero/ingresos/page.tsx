import Link from 'next/link';
import { Download } from 'lucide-react';
import { requirePagePermission } from '@/lib/auth/get-user';
import { prisma } from '@/lib/db';
import { loadMonthlyReport } from '@/lib/queries/reports';
import { formatPrice } from '@/lib/raffle/labels';
import { Card, SectionHeader, buttonStyles } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function AdminReportsPage() {
  await requirePagePermission('reports.view', '/administrador/dinero/ingresos');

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
  const highest = Math.max(1, ...months.flatMap((row) => [row.received, row.refunded]));
  const barHeight = (value: number) => (value > 0 ? `${Math.max(2, (value / highest) * 100)}%` : '0');

  return (
    <div className="space-y-8">
      <SectionHeader as="h1" title="Ingresos" action={<a href="/api/reportes/ingresos" download className={buttonStyles({ variant: 'secondary' })}><Download aria-hidden /> Descargar en CSV</a>} description="Últimos seis meses. El dinero recibido incluye pagos verificados y los que llegaron pero se van a devolver." />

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

      <section className="space-y-5">
        <h2 className="text-lg font-bold">Mes a mes</h2>
        {/* La tabla de abajo tiene los mismos datos para lectores de pantalla */}
        <div aria-hidden className="space-y-3">
          <p className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-[color:var(--muted-foreground)]">
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-[color:var(--success)]" /> Recibido</span>
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-[color:var(--border-strong)]" /> Devuelto</span>
          </p>
          <div className="grid grid-cols-6 items-end gap-2 border-b border-[color:var(--border-strong)] sm:gap-6">
            {months.map((row) => (
              <div key={row.month} className="space-y-1 text-center">
                <p className="truncate text-[0.6875rem] font-semibold tabular-nums sm:text-sm">{row.received > 0 ? `$${Math.round(row.received).toLocaleString('es-EC')}` : ''}</p>
                <div className="flex h-40 items-end justify-center gap-1">
                  <span className="w-1/3 max-w-10 rounded-t bg-[color:var(--success)]" style={{ height: barHeight(row.received) }} />
                  <span className="w-1/3 max-w-10 rounded-t bg-[color:var(--border-strong)]" style={{ height: barHeight(row.refunded) }} />
                </div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-6 gap-2 text-center text-xs capitalize text-[color:var(--muted-foreground)] sm:gap-6">
            {months.map((row) => <span key={row.month}>{new Date(`${row.month}-01`).toLocaleDateString('es-EC', { month: 'short', timeZone: 'UTC' })}</span>)}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-sm">
            <caption className="sr-only">Ingresos de los últimos seis meses</caption>
            <thead className="border-b border-[color:var(--border-strong)] text-left text-[color:var(--muted-foreground)]">
              <tr>
                <th scope="col" className="py-2 font-medium">Mes</th>
                {['Recibido', 'Devuelto', 'Neto', 'Pagos aprobados', 'Boletos', 'Registros'].map((label) => <th key={label} scope="col" className="py-2 text-right font-medium">{label}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--border)]">
              {[...months].reverse().map((row) => (
                <tr key={row.month}>
                  <th scope="row" className="py-3 text-left font-medium first-letter:uppercase">{new Date(`${row.month}-01`).toLocaleDateString('es-EC', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</th>
                  <td className="py-3 text-right tabular-nums">{formatPrice(row.received)}</td>
                  <td className="py-3 text-right tabular-nums">{formatPrice(row.refunded)}</td>
                  <td className="py-3 text-right font-semibold tabular-nums">{formatPrice(row.net)}</td>
                  <td className="py-3 text-right tabular-nums">{row.approved}</td>
                  <td className="py-3 text-right tabular-nums">{row.tickets}</td>
                  <td className="py-3 text-right tabular-nums">{row.signups}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Sorteos con más participación</h2>
        <Card className="divide-y divide-[color:var(--border)]">
          {topRaffles.length === 0 && <p className="p-4 text-sm text-[color:var(--muted-foreground)]">Aún no hay sorteos publicados.</p>}
          {topRaffles.map((raffle) => (
            <div key={raffle.id} className="flex items-center justify-between gap-3 p-4 text-sm">
              <Link href={`/administrador/sorteos/${raffle.id}`} className="truncate font-semibold hover:text-[color:var(--accent-text)]">{raffle.title}</Link>
              <span className="shrink-0 text-[color:var(--muted-foreground)]">
                {raffle._count.raffle_entries} boletos · {formatPrice(raffle.payment_transactions.reduce((sum, payment) => sum + (payment.refund && payment.refund.status !== 'dismissed' ? 0 : payment.amount), 0))}
              </span>
            </div>
          ))}
        </Card>
      </section>
    </div>
  );
}
