import 'server-only';

import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { recordAudit } from '../audit';
import { formatDate } from '../format';
import { forEachIsolated } from '../isolate';
import { notify } from '../notify';
import { getReferralSettings } from '../settings';
import { generateReferralCode } from './referral-code';
import { RECEIVED_CENTS, REFUND_CENTS } from '../payments/totals';

const DAY_MS = 86_400_000;

/** Otros pagos aprobados de esta persona. Uno devuelto por completo no cuenta como compra. */
async function keptPayments(tx: Prisma.TransactionClient, userId: string, except: string): Promise<number> {
  const [{ kept }] = await tx.$queryRaw<Array<{ kept: number }>>`
    SELECT COUNT(*)::int AS kept FROM payment_transactions p
    WHERE p.user_id = ${userId}::uuid AND p.id <> ${except}::uuid AND p.status IN ('approved', 'completed')
      AND ${RECEIVED_CENTS} > COALESCE((SELECT SUM(${REFUND_CENTS}) FROM refunds r WHERE r.transaction_id = p.id), 0)`;
  return kept;
}

/**
 * Decide, dentro de la aprobación, si este es el primer pago aprobado de una persona invitada y anota la recompensa
 * con las condiciones de hoy. El código se entrega aparte (`deliverReferralReward`): si esa parte falla, el pago
 * queda aprobado y el proceso automático la reintenta.
 */
export async function promiseReferralReward(tx: Prisma.TransactionClient, referredUserId: string, transactionId: string): Promise<string | null> {
  const referred = await tx.profiles.findUnique({
    where: { id: referredUserId },
    select: { referred_by: true, referrer: { select: { user: { select: { suspended_at: true } } } } },
  });
  if (!referred?.referred_by || referred.referred_by === referredUserId || referred.referrer?.user?.suspended_at) return null;

  // Dos aprobaciones simultáneas se deciden una después de la otra: la segunda ya ve la primera
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`referral:${referredUserId}`}))`;
  const [earlier, rewarded, settings] = [
    await keptPayments(tx, referredUserId, transactionId),
    await tx.referral_rewards.count({ where: { referred_user_id: referredUserId } }),
    await getReferralSettings(),
  ];
  if (earlier > 0 || rewarded > 0 || !settings.enabled || settings.percent <= 0) return null;

  const reward = await tx.referral_rewards.create({
    data: { referrer_id: referred.referred_by, referred_user_id: referredUserId, transaction_id: transactionId, percent: settings.percent, validity_days: settings.validityDays },
  });
  return reward.id;
}

/** Crea el código personal de un solo uso y avisa a quien invitó. Repetirla no entrega otro. */
export async function deliverReferralReward(rewardId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM referral_rewards WHERE id = ${rewardId}::uuid FOR UPDATE`;
    const reward = await tx.referral_rewards.findUnique({ where: { id: rewardId } });
    if (!reward || reward.delivered_at || !reward.percent || !reward.validity_days) return;

    const now = new Date();
    const validUntil = new Date(now.getTime() + reward.validity_days * DAY_MS);
    const code = await tx.discount_codes.create({
      data: {
        code: `REF-${generateReferralCode(8)}`,
        description: 'Recompensa por invitar a un amigo',
        discount_type: 'percent',
        value: reward.percent,
        applies_to: 'all',
        max_uses: 1,
        max_uses_per_user: 1,
        valid_until: validUntil,
        owner_user_id: reward.referrer_id,
        source: 'referral',
      },
    });
    await tx.referral_rewards.update({ where: { id: reward.id }, data: { discount_code_id: code.id, delivered_at: now } });

    await notify(tx, {
      userId: reward.referrer_id,
      title: 'Ganaste un código de descuento',
      message: `Una persona que invitaste completó su primer pago. Tu código ${code.code} te da ${reward.percent}% de descuento en tu próxima compra (válido hasta el ${formatDate(validUntil)}).`,
      type: 'success',
      actionUrl: '/app/referidos',
      email: 'essential',
      dedupeKey: `referral-reward:${reward.referred_user_id}`,
    });
    await recordAudit({ action: 'referral.reward', entityType: 'discount_code', entityId: code.id, data: { referrer_id: reward.referrer_id, referred_user_id: reward.referred_user_id } }, tx);
  });
}

/** Entrega las recompensas prometidas que quedaron pendientes por un fallo */
export async function deliverPendingReferralRewards(): Promise<void> {
  const pending = await prisma.referral_rewards.findMany({ where: { delivered_at: null }, select: { id: true }, orderBy: { created_at: 'asc' } });
  await forEachIsolated(pending, ({ id }) => deliverReferralReward(id));
}
