import Link from 'next/link';
import { Download } from 'lucide-react';
import { requirePagePermission } from '@/lib/auth/get-user';
import { prisma } from '@/lib/db';
import { loadMonthlyReport } from '@/lib/queries/reports';
import { raffleSales } from '@/lib/raffle/sales';
import { plural } from '@/lib/format';
import { formatPrice } from '@/lib/raffle/labels';
import { Card, SectionHeader, buttonStyles } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function AdminReportsPage() {
  await requirePagePermission('reports.view', '/administrador/dinero/ingresos');

  // Agregaciones en la base de datos (no se cargan filas individuales)
  const [months, funnel, topRaffles, discounts, referrals, owed, balances, discounted] = await Promise.all([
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
      },
    }),
    prisma.discount_redemptions.aggregate({ where: { status: 'confirmed' }, _sum: { amount: true } }),
    Promise.all([prisma.profiles.count({ where: { referred_by: { not: null } } }), prisma.referral_rewards.count()]),
    prisma.refunds.aggregate({ where: { status: { in: ['requested', 'ready'] } }, _count: true, _sum: { amount: true } }),
    prisma.balance_accounts.aggregate({ _sum: { cents: true } }),
    prisma.discount_redemptions.findMany({ where: { status: 'confirmed' }, distinct: ['transaction_id'], select: { transaction_id: true } }),
  ]);

  const sales = await raffleSales(prisma, topRaffles.map((raffle) => raffle.id));
  const byStatus = Object.fromEntries(funnel.map((row) => [row.status, row]));
  const reviewed = (byStatus.approved?._count ?? 0) + (byStatus.completed?._count ?? 0) + (byStatus.rejected?._count ?? 0);
  const approvalRate = reviewed ? Math.round((((byStatus.approved?._count ?? 0) + (byStatus.completed?._count ?? 0)) / reviewed) * 100) : null;
  const highest = Math.max(1, ...months.flatMap((row) => [row.received, row.refunded]));
  const current = months.at(-1)!;
  const barHeight = (value: number) => (value > 0 ? `${Math.max(2, (value / highest) * 100)}%` : '0');

  return (
    <div className="space-y-8">
      <SectionHeader as="h1" title="Ingresos" action={<a href="/api/reportes/ingresos" download className={buttonStyles({ variant: 'secondary' })}><Download aria-hidden /> Descargar en CSV</a>} />

      <section className="space-y-4">
        <h2 className="text-lg font-bold">Este mes</h2>
        <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            ['Vendiste', current.sold, 'Boletos y planes aprobados, con sus descuentos.'],
            ['Entró al banco', current.received, 'Todo lo que llegó, también lo que hay que devolver.'],
            ['Devolviste', current.refunded, owed._count > 0 ? `Faltan ${formatPrice(owed._sum.amount ?? 0)} por devolver.` : 'No debes devoluciones.'],
            ['Te queda', current.net, `Lo que entró menos lo devuelto. No descuenta premios ni gastos${(balances._sum.cents ?? 0) > 0 ? `, ni ${formatPrice(balances._sum.cents! / 100)} de saldo que es de las personas` : ''}.`],
          ].map(([label, value, note]) => (
            <Card key={String(label)} className="p-5">
              <dt className="text-sm text-[color:var(--muted-foreground)]">{label}</dt>
              <dd className="mt-1"><span className="block font-display text-2xl font-extrabold tabular-nums">{formatPrice(Number(value))}</span><span className="mt-1 block text-xs text-[color:var(--muted-foreground)]">{note}</span></dd>
            </Card>
          ))}
        </dl>
      </section>

      <section className="space-y-5">
        <h2 className="text-lg font-bold">Mes a mes</h2>
        {/* La tabla de abajo tiene los mismos datos para lectores de pantalla */}
        <div aria-hidden className="space-y-3">
          <p className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-[color:var(--muted-foreground)]">
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-[color:var(--success)]" /> Entró al banco</span>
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
                {['Vendido', 'Entró', 'Devuelto', 'Queda', 'Pagos aprobados', 'Boletos', 'Registros'].map((label) => <th key={label} scope="col" className="py-2 text-right font-medium">{label}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--border)]">
              {[...months].reverse().map((row) => (
                <tr key={row.month}>
                  <th scope="row" className="py-3 text-left font-medium first-letter:uppercase">{new Date(`${row.month}-01`).toLocaleDateString('es-EC', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</th>
                  <td className="py-3 text-right tabular-nums">{formatPrice(row.sold)}</td>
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
                {plural(raffle._count.raffle_entries, 'boleto')} · {formatPrice(sales.get(raffle.id)!.cents / 100)}
              </span>
            </div>
          ))}
        </Card>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Desde el inicio</h2>
        <dl className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)] text-sm">
          {[
            ['Pagos en revisión', String(byStatus.pending?._count ?? 0)],
            ['Pagos aprobados de los revisados', approvalRate === null ? '—' : `${approvalRate} %`],
            ['Descuentos dados', `${formatPrice(discounts._sum.amount ?? 0)} en ${discounted.length} ${discounted.length === 1 ? 'compra' : 'compras'}`],
            ['Personas invitadas que ya dieron recompensa', `${referrals[1]} de ${referrals[0]}`],
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 py-2.5"><dt className="text-[color:var(--muted-foreground)]">{label}</dt><dd className="text-right font-semibold tabular-nums">{value}</dd></div>
          ))}
        </dl>
      </section>
    </div>
  );
}
