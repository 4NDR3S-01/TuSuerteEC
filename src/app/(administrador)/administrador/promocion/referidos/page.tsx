import { requirePagePermission } from '@/lib/auth/get-user';
import { prisma } from '@/lib/db';
import { formatPrice } from '@/lib/format';
import { REWARD_SOURCES } from '@/lib/marketing/rewards';
import { getReferralSettings } from '@/lib/settings';
import { ReferralProgram } from '@/components/admin/referral-program';
import { SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function ReferralsPage() {
  await requirePagePermission('discounts.manage', '/administrador/promocion/referidos');
  const [settings, invited, bought, used, waiting] = await Promise.all([
    getReferralSettings(),
    prisma.profiles.count({ where: { referred_by: { not: null } } }),
    prisma.profiles.count({ where: { referred_by: { not: null }, payment_transactions: { some: { status: { in: ['approved', 'completed'] }, transaction_type: { not: 'balance_topup' } } } } }),
    prisma.discount_redemptions.aggregate({ where: { status: 'confirmed', discount_codes: { source: { in: REWARD_SOURCES } } }, _sum: { amount: true } }),
    prisma.discount_codes.count({ where: { source: { in: REWARD_SOURCES }, is_active: true, valid_until: { gt: new Date() }, redemptions: { none: { status: { in: ['pending', 'confirmed'] } } } } }),
  ]);

  return (
    <div className="space-y-8">
      <SectionHeader as="h1" title="Invita y gana" description="Descuentos para quien invita y para la persona invitada. Se suman hasta el tope que elijas." />
      <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
        {[['Personas invitadas', invited], ['Ya compraron', bought], ['Descontado hasta hoy', formatPrice(used._sum.amount ?? 0)], ['Descuentos sin usar', waiting]].map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-[color:var(--muted-foreground)]">{label}</dt>
            <dd className="font-display text-2xl font-extrabold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <ReferralProgram settings={settings} />
    </div>
  );
}
