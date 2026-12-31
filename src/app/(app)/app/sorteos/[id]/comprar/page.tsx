import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth/get-user';
import { can } from '@/lib/auth/roles';
import { formatDateTime, formatPrice } from '@/lib/format';
import { loadMyDiscounts } from '@/lib/marketing/discounts';
import { PURCHASE_SELECT, awaitingProof, toPurchase } from '@/lib/payments/purchase';
import { fetchActivePaymentMethods } from '@/lib/payments/server';
import { balanceForPurchase } from '@/lib/queries/balance';
import { getPublicRaffle } from '@/lib/queries/public';
import { ticketsHeldOrPending } from '@/lib/raffle/entries';
import { publicState } from '@/lib/raffle/public-state';
import { PurchaseSteps } from '@/components/payments/purchase-steps';
import { RafflePurchasePanel } from '@/components/raffles/raffle-purchase-panel';
import { Card } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

/** Solo la compra: cantidad, pago y comprobante. Las condiciones quedan a un toque. */
export default async function BuyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requirePageUser(`/app/sorteos/${id}/comprar`);
  const raffle = await getPublicRaffle(id);
  if (!raffle) notFound();

  const now = new Date();
  const [unfinished, paymentMethods, held, myDiscounts, balanceCents] = await Promise.all([
    prisma.payment_transactions.findFirst({ where: { raffle_id: raffle.id, user_id: user.id, ...awaitingProof(now) }, select: PURCHASE_SELECT }),
    fetchActivePaymentMethods('raffles'),
    ticketsHeldOrPending(prisma, raffle.id, user.id),
    loadMyDiscounts(user.id),
    balanceForPurchase(user.id),
  ]);
  const selling = publicState(raffle, now).key === 'open' && raffle.entry_mode !== 'subscribers_only' && can(user.role, 'raffles.participate');
  // La página del sorteo explica por qué no se puede comprar
  if (!selling && !unfinished) redirect(`/app/sorteos/${raffle.id}`);

  return (
    <div className="mx-auto w-full max-w-xl space-y-5">
      <Link href={`/app/sorteos/${raffle.id}`} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-[color:var(--muted-foreground)] hover:text-[color:var(--foreground)]">
        <ArrowLeft className="size-4" aria-hidden /> Ver el sorteo
      </Link>
      <div>
        <h1 className="text-2xl font-extrabold [overflow-wrap:anywhere] sm:text-3xl">{raffle.title}</h1>
        <p className="mt-1 text-[color:var(--muted-foreground)]">{formatPrice(raffle.ticket_price ?? 0)} por boleto{raffle.draw_date && ` · se sortea el ${formatDateTime(raffle.draw_date)}`}</p>
      </div>
      <Card className="p-5 sm:p-6">
        {selling ? (
          <RafflePurchasePanel
            raffleId={raffle.id}
            ticketPrice={raffle.ticket_price ?? 0}
            remainingAllowance={raffle.max_entries_per_user ? Math.max(0, raffle.max_entries_per_user - held.entries - held.pendingTickets) : null}
            paymentMethods={paymentMethods}
            myDiscounts={myDiscounts}
            balanceCents={balanceCents}
            current={unfinished && toPurchase(unfinished)}
          />
        ) : (
          <PurchaseSteps purchase={toPurchase(unfinished!)} existing />
        )}
      </Card>
    </div>
  );
}
