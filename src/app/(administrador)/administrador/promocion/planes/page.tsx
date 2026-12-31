import { inForce } from '@/lib/subscriptions/terms';
import { prisma, toPlain } from '@/lib/db';
import { requirePagePermission } from '@/lib/auth/get-user';
import { PlansTable } from '@/components/admin/plans-table';

export const dynamic = 'force-dynamic';

export default async function AdminPlansPage() {
  await requirePagePermission('plans.manage', '/administrador/promocion/planes');
  const plans = await prisma.plans.findMany({
    orderBy: { price: 'asc' },
    include: { _count: { select: { subscriptions: { where: { ...inForce(new Date()) } } } } },
  });
  return <PlansTable initialPlans={toPlain(plans)} />;
}
