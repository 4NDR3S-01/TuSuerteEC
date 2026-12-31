import Link from 'next/link';
import { requirePagePermission } from '@/lib/auth/get-user';
import { formatPrice } from '@/lib/format';
import { loadBalances } from '@/lib/queries/balance';
import { pageParam, readParams, type SearchParams } from '@/lib/queries/page';
import { BalanceSettingsButton, PendingAdjustments } from '@/components/admin/balance-management';
import { Pager } from '@/components/ops/pager';
import { Notice, SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function BalancesPage({ searchParams }: { searchParams?: SearchParams }) {
  const admin = await requirePagePermission('refunds.manage', '/administrador/dinero/saldos');
  const { settings, owed, topups, withdrawing, adjustments, people } = await loadBalances(pageParam((await readParams(searchParams)).pagina));

  return (
    <div className="space-y-9">
      <SectionHeader as="h1" title="Saldos" description="Dinero que las personas recargaron y todavía no gastan. No es tuyo hasta que compran." action={<BalanceSettingsButton settings={settings} />} />
      {!settings.enabled && <Notice tone="info" title="El saldo está apagado">Nadie ve esta opción. Enciéndela cuando tengas la consulta legal sobre guardar dinero de clientes.</Notice>}

      <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-3">
        <div><dt className="text-sm text-[color:var(--muted-foreground)]">Debes a las personas</dt><dd className="font-display text-3xl font-extrabold tabular-nums">{formatPrice(owed / 100)}</dd></div>
        <div><dt className="text-sm text-[color:var(--muted-foreground)]">Recargas por revisar</dt><dd className="font-display text-3xl font-extrabold tabular-nums">{topups > 0 ? <Link href="/administrador/dinero/pagos" className="underline">{topups}</Link> : 0}</dd></div>
        <div><dt className="text-sm text-[color:var(--muted-foreground)]">Retiros por pagar</dt><dd className="font-display text-3xl font-extrabold tabular-nums">{withdrawing.count > 0 ? <Link href="/administrador/dinero/devoluciones" className="underline">{formatPrice(withdrawing.amount)}</Link> : 0}</dd></div>
      </dl>

      {adjustments.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Ajustes por decidir</h2>
          <PendingAdjustments rows={adjustments} currentUserId={admin.id} />
        </section>
      )}

      {people.total > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Personas con saldo</h2>
          <ul className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)] text-sm">
            {people.rows.map((person) => (
              <li key={person.id}>
                <Link href={`/administrador/personas/${person.id}`} className="flex min-h-11 items-center justify-between gap-4 px-2 py-3 hover:bg-[color:var(--muted)]/60">
                  <span className="min-w-0 [overflow-wrap:anywhere]"><span className="font-semibold">{person.name}</span> <span className="text-[color:var(--muted-foreground)]">{person.idNumber}</span></span>
                  <span className="font-bold tabular-nums">{formatPrice(person.cents / 100)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <Pager page={people.page} pages={people.pages} total={people.total} params={{}} noun={['persona', 'personas']} />
        </section>
      )}
    </div>
  );
}
