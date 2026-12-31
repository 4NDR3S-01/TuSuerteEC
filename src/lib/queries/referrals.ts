import 'server-only';

import { prisma } from '../db';
import { availableRewards } from '../marketing/discounts';
import { rewardsThisMonth } from '../marketing/referrals';
import { discountName } from '../marketing/rewards';
import { getReferralSettings } from '../settings';
import { getBaseUrl } from '../utils/get-base-url';

export type RewardState = 'available' | 'reserved' | 'used' | 'expired' | 'voided';

/** Todo lo que muestra «Invita y gana» */
export async function loadMyReferrals(userId: string) {
  const now = new Date();
  const [profile, invited, bought, month, codes, usable, settings] = await Promise.all([
    prisma.profiles.findUniqueOrThrow({ where: { id: userId }, select: { referral_code: true } }),
    prisma.profiles.count({ where: { referred_by: userId } }),
    prisma.profiles.count({ where: { referred_by: userId, payment_transactions: { some: { status: { in: ['approved', 'completed'] }, transaction_type: { not: 'balance_topup' } } } } }),
    rewardsThisMonth(prisma, userId, now),
    prisma.discount_codes.findMany({
      where: { owner_user_id: userId },
      orderBy: { created_at: 'desc' },
      select: { id: true, code: true, source: true, value: true, valid_until: true, is_active: true, redemptions: { where: { status: { in: ['pending', 'confirmed'] } }, select: { status: true, transaction_id: true } } },
    }),
    availableRewards(prisma, userId),
    getReferralSettings(),
  ]);

  const rewards = codes.map((code) => {
    const use = code.redemptions[0];
    const state: RewardState = use ? (use.status === 'confirmed' ? 'used' : 'reserved')
      : usable.some((reward) => reward.id === code.id) ? 'available'
        : !code.is_active || (code.valid_until && code.valid_until > now) ? 'voided' : 'expired';
    return { id: code.id, name: discountName(code), percent: code.value, validUntil: code.valid_until, state, paymentId: use?.transaction_id ?? null };
  });
  return { code: profile.referral_code, link: `${getBaseUrl()}/registro?ref=${profile.referral_code}`, invited, bought, month, rewards, usable, settings };
}
