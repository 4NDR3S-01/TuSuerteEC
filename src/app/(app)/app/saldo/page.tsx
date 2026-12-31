import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePageUser } from '@/lib/auth/get-user';
import { can } from '@/lib/auth/roles';
import { formatPrice } from '@/lib/format';
import { fetchActivePaymentMethods } from '@/lib/payments/server';
import { loadMyBalance } from '@/lib/queries/balance';
import { pageParam, readParams, type SearchParams } from '@/lib/queries/page';
import { ownRefund } from '@/lib/refunds/own';
import { TopupForm, WithdrawForm } from '@/components/payments/balance-forms';
import { MovementList } from '@/components/payments/movement-list';
import { RefundCard } from '@/components/payments/refund-card';
import { Pager } from '@/components/ops/pager';
import { ButtonLink, Notice } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function BalancePage({ searchParams }: { searchParams?: SearchParams }) {
  const user = await requirePageUser('/app/saldo');
  const [{ settings, cents, movements, unfinished, reviewing, withdrawals }, methods] = await Promise.all([
    loadMyBalance(user.id, pageParam((await readParams(searchParams)).pagina)), fetchActivePaymentMethods('raffles'),
  ]);
  if (!settings.enabled && movements.total === 0 && !unfinished && !reviewing) notFound();

  const money = (value: number) => formatPrice(value / 100);
  const room = settings.maxCents - cents;
  const waiting = withdrawals.some((refund) => refund.status === 'ready');
  const buys = settings.enabled && can(user.role, 'raffles.participate');
  return (
    <div className="mx-auto w-full max-w-3xl space-y-8">
      <div>
        <h1 className="text-2xl font-extrabold sm:text-3xl">Saldo</h1>
        <p className="mt-3 font-display text-5xl font-extrabold tabular-nums">{money(cents)}</p>
        {reviewing && <p className="mt-2"><Link href={`/app/pagos/${reviewing.id}`} className="font-semibold underline">{formatPrice(reviewing.amount)} en revisión</Link>. Podrás usarlos cuando los aprobemos.</p>}
        {buys && cents > 0 && <ButtonLink href="/app/sorteos" className="mt-4">Comprar boletos</ButtonLink>}
      </div>

      {!settings.enabled && <Notice tone="info">Las recargas y las compras con saldo están en pausa. Puedes retirar tu saldo cuando quieras.</Notice>}

      <TopupForm available={buys && !reviewing && room >= settings.minTopupCents && methods.length > 0} methods={methods} minCents={settings.minTopupCents} maxCents={settings.maxCents} roomCents={room} current={unfinished} />

      {withdrawals.map((refund) => <RefundCard key={`${refund.id}:${refund.updated_at.toISOString()}`} idPrefix={refund.id} holderName={user.fullName} refund={ownRefund(refund)} />)}

      {movements.total > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Movimientos</h2>
          <MovementList rows={movements.rows} paymentHref={(id) => `/app/pagos/${id}`} />
          <Pager page={movements.page} pages={movements.pages} total={movements.total} params={{}} noun={['movimiento', 'movimientos']} />
        </section>
      )}

      {cents > 0 && !waiting && (
        <details className="border-t border-[color:var(--border)] pt-4">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Retirar a mi cuenta bancaria</summary>
          <div className="pt-3"><WithdrawForm balanceCents={cents} holderName={user.fullName} /></div>
        </details>
      )}
    </div>
  );
}
