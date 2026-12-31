import { prisma, toPlain } from '../../../../lib/db';
import { requirePageUser } from '../../../../lib/auth/get-user';
import { can } from '../../../../lib/auth/roles';
import { TEAM_CANNOT_BUY } from '../../../../lib/payments/requests';
import { Notice } from '../../../../components/ui/kit';
import { fetchActivePaymentMethods } from '../../../../lib/payments/server';
import { daysLostOnPlanChange } from '../../../../lib/subscriptions/lifecycle';
import { loadPlanPayments } from '../../../../lib/queries/participations';
import { PaymentRows } from '../../../../components/app/participation-card';
import { PlansPage } from '../../../../components/plans/plans-page';

export const dynamic = 'force-dynamic';

export default async function PlanesPage() {
  const user = await requirePageUser('/app/planes');

  const [plans, subscription, pending, paymentMethods, payments] = await Promise.all([
    prisma.plans.findMany({
      where: { is_active: true },
      select: { id: true, name: true, description: true, price: true, currency: true, interval: true, benefits: true, is_featured: true, max_concurrent_raffles: true },
      orderBy: { price: 'asc' },
    }),
    prisma.subscriptions.findFirst({
      where: { user_id: user.id, status: 'active', current_period_end: { gt: new Date() } },
      orderBy: { current_period_end: 'desc' },
      select: { plan_id: true, current_period_end: true, plans: { select: { name: true } } },
    }),
    prisma.payment_transactions.count({ where: { user_id: user.id, transaction_type: 'subscription', status: 'pending' } }),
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
          ? { planId: subscription.plan_id, planName: subscription.plans?.name ?? 'actual', periodEnd: subscription.current_period_end!.toISOString(), daysLeft: daysLostOnPlanChange(subscription.current_period_end!, new Date()) }
          : null
      }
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
