import { inForce, paidAhead } from '../../../../lib/subscriptions/terms';
import { prisma, toPlain } from '../../../../lib/db';
import { requirePageUser } from '../../../../lib/auth/get-user';
import { can } from '../../../../lib/auth/roles';
import { PURCHASE_SELECT, awaitingProof, toPurchase } from '../../../../lib/payments/purchase';
import { TEAM_CANNOT_BUY } from '../../../../lib/payments/requests';
import { Notice } from '../../../../components/ui/kit';
import { fetchActivePaymentMethods } from '../../../../lib/payments/server';
import { loadPlanPayments } from '../../../../lib/queries/participations';
import { PaymentRows } from '../../../../components/app/participation-card';
import { PlansPage } from '../../../../components/plans/plans-page';

export const dynamic = 'force-dynamic';

export default async function PlanesPage() {
  const user = await requirePageUser('/app/planes');

  const [plans, subscription, ahead, pending, unfinished, paymentMethods, payments] = await Promise.all([
    prisma.plans.findMany({
      where: { is_active: true },
      select: { id: true, name: true, description: true, price: true, currency: true, interval: true, benefits: true, is_featured: true, max_concurrent_raffles: true },
      orderBy: { price: 'asc' },
    }),
    prisma.subscriptions.findFirst({
      where: { user_id: user.id, ...inForce(new Date()) },
      orderBy: { current_period_end: 'desc' },
      select: { plan_id: true, current_period_end: true, plans: { select: { name: true } } },
    }),
    prisma.subscriptions.findMany({ where: { user_id: user.id, ...paidAhead(new Date()) }, orderBy: { current_period_end: 'asc' }, select: { id: true, current_period_start: true, current_period_end: true, status: true, plans: { select: { name: true } } } }),
    prisma.payment_transactions.count({ where: { user_id: user.id, transaction_type: 'subscription', status: 'pending' } }),
    prisma.payment_transactions.findFirst({ where: { user_id: user.id, transaction_type: 'subscription', ...awaitingProof(new Date()) }, select: PURCHASE_SELECT }),
    fetchActivePaymentMethods('plans'),
    loadPlanPayments(user.id),
  ]);

  return (
    <div className="space-y-10">
    {!can(user.role, 'raffles.participate') && <Notice tone="info">{TEAM_CANNOT_BUY}</Notice>}
    <PlansPage
      plans={toPlain(plans)}
      activeSubscription={
        subscription
          ? { planId: subscription.plan_id, planName: subscription.plans?.name ?? 'actual', periodEnd: subscription.current_period_end!.toISOString() }
          : null
      }
      startsAt={ahead.at(-1)?.current_period_end?.toISOString() ?? null}
      upcoming={ahead.filter((row) => row.status === 'scheduled' && row.current_period_start! > new Date()).map((row) => ({ id: row.id, name: row.plans?.name ?? 'nuevo', start: row.current_period_start!.toISOString(), end: row.current_period_end!.toISOString() }))}
      unfinished={unfinished && { planId: String((unfinished.metadata as { plan_id?: string } | null)?.plan_id), purchase: toPurchase(unfinished) }}
      hasPendingRequest={pending > 0}
      paymentMethods={paymentMethods}
    />
    {payments.length > 0 && (
      <section className="mx-auto w-full max-w-6xl space-y-3">
        <h2 className="text-lg font-bold">Tus pagos de planes</h2>
        <PaymentRows payments={payments} />
      </section>
    )}
    </div>
  );
}
