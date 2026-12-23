import { requirePagePermission } from '@/lib/auth/get-user';
import { prisma } from '@/lib/db';
import { getReferralSettings } from '@/lib/settings';
import { ReferralProgram } from '@/components/admin/marketing-management';
import { SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function ReferralsPage() {
  await requirePagePermission('discounts.manage', '/administrador/promocion/referidos');
  const [settings, referred, rewards, redeemed] = await Promise.all([
    getReferralSettings(),
    prisma.profiles.count({ where: { referred_by: { not: null } } }),
    prisma.referral_rewards.count(),
    prisma.discount_redemptions.count({ where: { status: 'confirmed', discount_codes: { source: 'referral' } } }),
  ]);

  return (
    <div className="space-y-6">
      <SectionHeader as="h1" title="Programa de referidos" description="Premia con un descuento a quien invita a otra persona que compra." />
      <ReferralProgram settings={settings} stats={{ referred, rewards, redeemed }} />
    </div>
  );
}
