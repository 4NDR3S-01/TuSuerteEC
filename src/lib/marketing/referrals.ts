import 'server-only';

import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { recordAudit } from '../audit';
import { can } from '../auth/roles';
import { ecuadorDay, formatDate, formatPrice } from '../format';
import { forEachIsolated } from '../isolate';
import { notify } from '../notify';
import { getReferralSettings, type ReferralSettings } from '../settings';
import { hasKeptPayment } from './first-purchase';
import { generateReferralCode } from './referral-code';

type Tx = Prisma.TransactionClient;

const DAY_MS = 86_400_000;

/** Primer instante del mes en Ecuador */
export const monthStart = (now: Date) => new Date(`${ecuadorDay(now).slice(0, 7)}-01T00:00:00-05:00`);

/** Los últimos nueve dígitos: «0991234567» y «+593 99 123 4567» son el mismo teléfono */
const phoneKey = (phone: string | null | undefined) => (phone ?? '').replace(/\D/g, '').slice(-9);
export const samePhone = (a: string | null | undefined, b: string | null | undefined) => phoneKey(a).length === 9 && phoneKey(a) === phoneKey(b);

/** Dos cuentas con el mismo teléfono o la misma cuenta bancaria se consideran de la misma persona */
async function looksLikeSamePerson(tx: Tx, a: { id: string; phone_number: string }, b: { id: string; phone_number: string }): Promise<boolean> {
  if (samePhone(a.phone_number, b.phone_number)) return true;
  const [{ shared }] = await tx.$queryRaw<Array<{ shared: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM refunds x JOIN refunds y ON x.bank_name = y.bank_name AND x.account_last4 = y.account_last4
      WHERE x.user_id = ${a.id}::uuid AND y.user_id = ${b.id}::uuid
    ) AS shared`;
  return shared;
}

/** Premios que esta persona ya ganó en el mes */
export const rewardsThisMonth = (db: Tx | typeof prisma, referrerId: string, now: Date) =>
  db.referral_rewards.count({ where: { referrer_id: referrerId, voided_at: null, created_at: { gte: monthStart(now) } } });

/** Descuento de bienvenida de una persona invitada: vale solo en su primera compra */
export async function giveWelcomeDiscount(tx: Tx, userId: string, { friendPercent, validityDays }: ReferralSettings): Promise<void> {
  const validUntil = new Date(Date.now() + validityDays * DAY_MS);
  await tx.discount_codes.create({
    data: {
      code: `BIENVENIDA-${generateReferralCode(8)}`, description: 'Primera compra de una persona invitada', discount_type: 'percent', value: friendPercent,
      applies_to: 'all', max_uses: 1, max_uses_per_user: 1, valid_until: validUntil, owner_user_id: userId, source: 'welcome',
    },
  });
  await notify(tx, {
    userId,
    title: `Tienes ${friendPercent} % en tu primera compra`,
    message: `Te invitó un amigo. El descuento se aplica solo al comprar boletos o un plan, hasta el ${formatDate(validUntil)}.`,
    type: 'success',
    actionUrl: '/app/sorteos',
    email: null,
    dedupeKey: `welcome-discount:${userId}`,
  });
}

/**
 * Decide, dentro de la aprobación, si este es el primer pago de una persona invitada y anota la recompensa con las
 * condiciones de hoy. El descuento se entrega aparte (`deliverReferralReward`): si esa parte falla, el pago queda
 * aprobado y el proceso automático la reintenta.
 */
export async function promiseReferralReward(tx: Tx, referredUserId: string, transactionId: string, paidCents: number): Promise<string | null> {
  const referred = await tx.profiles.findUnique({
    where: { id: referredUserId },
    select: { id: true, phone_number: true, referrer: { select: { id: true, phone_number: true, role: true, user: { select: { suspended_at: true } } } } },
  });
  const referrer = referred?.referrer;
  if (!referrer || referrer.id === referredUserId || referrer.user?.suspended_at || !can(referrer.role, 'raffles.participate')) return null;

  // Dos aprobaciones a la vez se deciden una después de la otra, tanto de la persona invitada como de quien invitó
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`referral:${referredUserId}`}))`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`referrer:${referrer.id}`}))`;
  const settings = await getReferralSettings(tx);
  if (!settings.enabled || paidCents < settings.minPaymentCents) return null;
  // Una anulada no cuenta: si la compra se hizo bien después, la recompensa se gana otra vez
  const previous = await tx.referral_rewards.findUnique({ where: { referred_user_id: referredUserId }, select: { id: true, voided_at: true } });
  if ((previous && !previous.voided_at) || (await hasKeptPayment(tx, referredUserId, transactionId))) return null;
  if ((await rewardsThisMonth(tx, referrer.id, new Date())) >= settings.monthlyLimit) return null;
  if (await looksLikeSamePerson(tx, referred, referrer)) {
    await recordAudit({ action: 'referral.blocked', entityType: 'user', entityId: referredUserId, data: { referrer_id: referrer.id, transaction_id: transactionId } }, tx);
    return null;
  }

  const promised = { transaction_id: transactionId, percent: settings.percent, validity_days: settings.validityDays };
  const reward = previous
    ? await tx.referral_rewards.update({ where: { id: previous.id }, data: { ...promised, voided_at: null, delivered_at: null, discount_code_id: null, created_at: new Date() } })
    : await tx.referral_rewards.create({ data: { ...promised, referrer_id: referrer.id, referred_user_id: referredUserId } });
  return reward.id;
}

/** Crea el descuento personal de un solo uso y avisa a quien invitó. Repetirla no entrega otro. */
export async function deliverReferralReward(rewardId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM referral_rewards WHERE id = ${rewardId}::uuid FOR UPDATE`;
    const reward = await tx.referral_rewards.findUnique({ where: { id: rewardId } });
    if (!reward || reward.delivered_at || reward.voided_at || !reward.percent || !reward.validity_days) return;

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

    const { capPercent, capCents } = await getReferralSettings(tx);
    await notify(tx, {
      userId: reward.referrer_id,
      title: `Ganaste ${reward.percent} % de descuento`,
      message: `Una persona que invitaste hizo su primera compra. El descuento se aplica solo en tu próxima compra y se suma a los que ya tengas, hasta ${capPercent} % y ${formatPrice(capCents / 100)} por compra. Vence el ${formatDate(validUntil)}.`,
      type: 'success',
      actionUrl: '/app/referidos',
      email: 'essential',
      dedupeKey: `referral-reward:${code.id}`,
    });
    await recordAudit({ action: 'referral.reward', entityType: 'discount_code', entityId: code.id, data: { referrer_id: reward.referrer_id, referred_user_id: reward.referred_user_id } }, tx);
  });
}

/** Anula la recompensa que dieron estos pagos si se deshicieron y todavía no se usó */
export async function voidReferralRewards(tx: Tx, transactionIds: string[]): Promise<void> {
  const rewards = await tx.referral_rewards.findMany({ where: { transaction_id: { in: transactionIds }, voided_at: null }, select: { id: true } });
  for (const { id } of rewards) {
    // Mismo orden que al entregarla. Con el código bloqueado, una compra que lo use a la vez espera o ya ocurrió
    await tx.$queryRaw`SELECT id FROM referral_rewards WHERE id = ${id}::uuid FOR UPDATE`;
    const { discount_code_id: codeId, referrer_id: referrerId } = await tx.referral_rewards.findUniqueOrThrow({ where: { id } });
    if (codeId) {
      await tx.$queryRaw`SELECT id FROM discount_codes WHERE id = ${codeId}::uuid FOR UPDATE`;
      if ((await tx.discount_redemptions.count({ where: { code_id: codeId, status: { in: ['pending', 'confirmed'] } } })) > 0) continue;
      await tx.discount_codes.update({ where: { id: codeId }, data: { is_active: false } });
      await notify(tx, {
        userId: referrerId,
        title: 'Un descuento quedó sin efecto',
        message: 'La compra de la persona que invitaste se deshizo, así que su descuento ya no vale. Si vuelve a comprar, lo ganas otra vez.',
        actionUrl: '/app/referidos',
        email: null,
        dedupeKey: `referral-void:${codeId}`,
      });
    }
    await tx.referral_rewards.update({ where: { id }, data: { voided_at: new Date() } });
    await recordAudit({ action: 'referral.void', entityType: 'user', entityId: referrerId, data: { reward_id: id } }, tx);
  }
}

/** Entrega las recompensas prometidas que quedaron pendientes por un fallo */
export async function deliverPendingReferralRewards(): Promise<void> {
  const pending = await prisma.referral_rewards.findMany({ where: { delivered_at: null, voided_at: null }, select: { id: true }, orderBy: { created_at: 'asc' } });
  await forEachIsolated(pending, ({ id }) => deliverReferralReward(id));
}
