import 'server-only';

import { Prisma } from '@prisma/client';
import { recordAudit } from '../audit';
import { can } from '../auth/roles';
import { lockBalance, moveBalance } from '../balance/ledger';
import { TOPUP } from '../balance/method';
import { formatDate, formatPrice, plural } from '../format';
import { releaseDiscounts } from '../marketing/discounts';
import { deliverReferralReward, promiseReferralReward } from '../marketing/referrals';
import { notify } from '../notify';
import { createRaffleEntries, enrollSubscriptionInActiveRaffles } from '../raffle/entries';
import { createRefund } from '../refunds/service';
import { getBalanceSettings } from '../settings';
import { addPlanInterval } from '../subscriptions/period';
import { paidAhead, purchasedTerms } from '../subscriptions/terms';
import { fromCents, toCents } from './money';
import { settle } from './received';

type Tx = Prisma.TransactionClient;

/** Error con mensaje apto para quien revisa */
export class ReviewError extends Error {
  constructor(message: string, readonly resolvedBy?: { name: string; status: string }) {
    super(message);
  }
}

const LATE_REASON = 'Tu compra ya no estaba disponible cuando enviaste el comprobante.';
const LATE_MESSAGE = 'Pago confirmado. La compra ya no estaba disponible: creamos la devolución.';

type Options = {
  /** Quien aprueba; en una compra con saldo, la propia persona */
  actor: { id: string; role: string };
  /** Lo que llegó, en centavos */
  received: number;
  adminComment?: string | null;
  /** Otras solicitudes con la misma referencia, ya explicadas */
  matches?: string[];
  acceptPartial?: boolean;
  /** Pagado con saldo: nadie lo revisa */
  instant?: boolean;
};

/** Entrega lo que da un pago ya bloqueado: boletos, plan o saldo. Todo en la misma transacción que lo confirma. */
export async function fulfil(tx: Tx, transaction: Prisma.payment_transactionsGetPayload<object>, { actor, received, adminComment = null, matches = [], acceptPartial = false, instant = false }: Options) {
  const metadata = (transaction.metadata ?? {}) as Record<string, unknown>;
  const due = toCents(transaction.amount);
  const reviewData = { status: 'approved', reviewed_by: instant ? null : actor.id, reviewed_at: new Date(), admin_comment: adminComment, received_cents: received };
  const repeated = matches.length > 0 ? { repeated_with: matches } : {};

  await tx.discount_redemptions.updateMany({ where: { transaction_id: transaction.id, status: 'pending' }, data: { status: 'confirmed' } });

  /** Confirma que el dinero llegó, pero no da nada a cambio: se devuelve */
  const refundInstead = async (reason: string, detail: Record<string, unknown>, message: string) => {
    await tx.payment_transactions.update({ where: { id: transaction.id }, data: reviewData });
    const canceled = transaction.raffle_id !== null && (await tx.raffles.count({ where: { id: transaction.raffle_id, status: 'canceled' } })) > 0;
    await releaseDiscounts(tx, [transaction.id], { renew: canceled });
    await createRefund(tx, { transactionId: transaction.id, reason, actor });
    await recordAudit(
      { actorId: actor.id, actorRole: actor.role, action: instant ? 'payment.balance' : 'payment.approve', entityType: 'payment', entityId: transaction.id, data: { tickets: [], amount: fromCents(received), ...detail, ...repeated } },
      tx,
    );
    return { kind: 'refund' as const, transaction, message };
  };

  if (transaction.transaction_type === 'raffle_ticket' && transaction.raffle_id) {
    const requested = Number(metadata.tickets_requested ?? 1);
    const ordered = Number.isInteger(requested) && requested > 0 ? requested : 1;

    // Bloqueado: el proceso automático no puede cambiar el estado mientras se decide
    await tx.$queryRaw`SELECT id FROM raffles WHERE id = ${transaction.raffle_id}::uuid FOR UPDATE`;
    const raffle = await tx.raffles.findUnique({ where: { id: transaction.raffle_id }, select: { status: true, entry_mode: true, title: true } });
    if (raffle?.status === 'canceled') return refundInstead(`Se canceló el sorteo "${raffle.title}".`, { raffle_canceled: true }, 'Pago confirmado. Como el sorteo se canceló, creamos la devolución.');
    if (transaction.is_late) return refundInstead(LATE_REASON, { late: true }, LATE_MESSAGE);
    if (!raffle || !['active', 'verifying'].includes(raffle.status)) {
      throw new ReviewError('El sorteo ya no está activo, así que no se pueden emitir boletos. Rechaza el pago e indica si el dinero llegó para crear la devolución.');
    }
    if (raffle.entry_mode === 'subscribers_only') {
      throw new ReviewError('Este sorteo es solo para suscriptores y no admite boletos comprados. Rechaza el pago e indica si el dinero llegó para crear la devolución.');
    }

    const covers = settle(received, due, ordered);
    const tickets = covers.tickets!;
    if (!covers.full && (!acceptPartial || tickets === 0)) {
      throw new ReviewError(tickets === 0 ? 'Lo que llegó no alcanza ni para un boleto. Devuélvelo todo.' : 'Llegó menos de lo que cuesta la compra. Elige si emites los boletos cubiertos o devuelves todo.');
    }

    await tx.payment_transactions.update({ where: { id: transaction.id }, data: { ...reviewData, metadata: { ...metadata, tickets_issued: tickets } as Prisma.InputJsonValue } });
    const difference = covers.full ? 'Pagaste más de lo que costaba tu compra.' : `Pagaste ${formatPrice(fromCents(received))} de ${formatPrice(transaction.amount)}: alcanzó para ${plural(tickets, 'boleto')} de ${ordered}.`;
    if (covers.excess > 0) await createRefund(tx, { transactionId: transaction.id, cents: covers.excess, reason: difference, actor });

    let entries;
    try {
      entries = await createRaffleEntries(tx, {
        raffleId: transaction.raffle_id,
        userId: transaction.user_id,
        entrySource: 'manual_purchase',
        subscriptionId: transaction.subscription_id,
        paymentTransactionId: transaction.id,
        count: tickets,
      });
    } catch (entryError) {
      throw new ReviewError(`No se pudieron emitir los boletos: ${entryError instanceof Error ? entryError.message : 'error desconocido'}`);
    }

    const numbers = entries.map((entry) => entry.ticket_number);
    const yours = tickets === 1 ? `Tu boleto es el ${numbers[0]}.` : `Tus ${tickets} boletos: ${numbers.slice(0, 10).join(', ')}${numbers.length > 10 ? '…' : ''}.`;
    await notify(tx, {
      userId: transaction.user_id,
      title: instant ? 'Compra lista' : covers.full ? 'Pago aprobado' : 'Pago aprobado en parte',
      message: `${instant ? `Pagaste ${formatPrice(transaction.amount)} con tu saldo por "${raffle.title}".` : `Tu pago para "${raffle.title}" fue verificado.`} ${covers.full ? '' : `${difference} `}${yours}`,
      type: 'success',
      actionUrl: '/app/boletos',
      email: 'essential',
      dedupeKey: `payment-approved:${transaction.id}`,
    });

    await recordAudit(
      { actorId: actor.id, actorRole: actor.role, action: instant ? 'payment.balance' : 'payment.approve', entityType: 'payment', entityId: transaction.id, data: { tickets: numbers, amount: fromCents(received), ...(received === due ? {} : { due: transaction.amount, refunded: fromCents(covers.excess) }), ...repeated } },
      tx,
    );

    return {
      kind: 'raffle' as const,
      transaction,
      rewardId: await promiseReferralReward(tx, transaction.user_id, transaction.id, Math.min(received, due)),
      message: `${tickets === 1 ? `Pago aprobado. Boleto ${numbers[0]} emitido.` : `Pago aprobado. ${tickets} boletos emitidos.`}${covers.excess > 0 ? ` Creamos la devolución de ${formatPrice(fromCents(covers.excess))}.` : ''}`,
    };
  }

  if (transaction.transaction_type === TOPUP) {
    if (transaction.is_late) return refundInstead(LATE_REASON, { late: true }, LATE_MESSAGE);
    // Se acredita lo que llegó, no lo que se declaró, sin pasar el máximo por persona
    const { maxCents } = await getBalanceSettings(tx);
    const credit = Math.min(received, Math.max(0, maxCents - (await lockBalance(tx, transaction.user_id))));
    const over = `Tu saldo llega a lo sumo a ${formatPrice(fromCents(maxCents))}.`;
    if (credit === 0) return refundInstead(over, { balance_full: true }, 'Pago confirmado. La persona ya tiene el saldo máximo: creamos la devolución.');
    await tx.payment_transactions.update({ where: { id: transaction.id }, data: reviewData });
    if (received > credit) await createRefund(tx, { transactionId: transaction.id, cents: received - credit, reason: over, actor });
    const balance = await moveBalance(tx, { userId: transaction.user_id, cents: credit, kind: 'topup', key: `topup:${transaction.id}:${transaction.submitted_at?.toISOString() ?? ''}`, transactionId: transaction.id, actorId: actor.id });
    await notify(tx, {
      userId: transaction.user_id,
      title: 'Recarga acreditada',
      message: `Sumamos ${formatPrice(fromCents(credit))} a tu saldo. Ahora tienes ${formatPrice(fromCents(balance))}.`,
      type: 'success',
      actionUrl: '/app/saldo',
      email: 'essential',
      dedupeKey: `payment-approved:${transaction.id}`,
    });
    await recordAudit(
      { actorId: actor.id, actorRole: actor.role, action: 'payment.approve', entityType: 'payment', entityId: transaction.id, data: { topup: true, amount: fromCents(received), credited: fromCents(credit), balance: fromCents(balance), ...repeated } },
      tx,
    );
    return { kind: 'topup' as const, transaction, message: `Recarga acreditada: ${formatPrice(fromCents(credit))}. El saldo de la persona es ${formatPrice(fromCents(balance))}.` };
  }

  if (transaction.transaction_type === 'subscription') {
    if (transaction.is_late) return refundInstead(LATE_REASON, { late: true }, LATE_MESSAGE);
    const planId = typeof metadata.plan_id === 'string' ? metadata.plan_id : null;
    const plan = planId ? await tx.plans.findUnique({ where: { id: planId } }) : null;
    if (!plan) throw new ReviewError('El plan asociado a este pago ya no existe');
    const buyer = await tx.profiles.findUniqueOrThrow({ where: { id: transaction.user_id }, select: { role: true } });
    if (!can(buyer.role, 'raffles.participate')) {
      throw new ReviewError('Esta persona ahora es del equipo y no participa en sorteos: el plan no le serviría. Rechaza el pago e indica si el dinero llegó para crear la devolución.');
    }
    const terms = purchasedTerms(metadata, plan);
    const covers = settle(received, due, null);
    if (!covers.full) throw new ReviewError('Llegó menos de lo que cuesta el plan, y un plan no se da en partes. Devuelve todo.');

    await tx.payment_transactions.update({ where: { id: transaction.id }, data: reviewData });
    if (covers.excess > 0) await createRefund(tx, { transactionId: transaction.id, cents: covers.excess, reason: 'Pagaste más de lo que costaba tu plan.', actor });

    // Dos pagos de la misma persona aprobados a la vez van uno después del otro
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`plan:${transaction.user_id}`}))`;
    const now = new Date();
    const last = await tx.subscriptions.findFirst({ where: { user_id: transaction.user_id, ...paidAhead(now) }, orderBy: { current_period_end: 'desc' } });
    const startsAt = last?.current_period_end ?? now;
    const endsAt = addPlanInterval(startsAt, terms.interval);
    const waits = last !== null && last.plan_id !== plan.id;
    // El mismo plan se alarga; uno distinto empieza cuando termina lo ya pagado
    const subscription = last && !waits
      ? await tx.subscriptions.update({
          where: { id: last.id },
          // El estado se repite por si el proceso automático la dio por vencida en este instante
          data: { status: last.status, current_period_end: endsAt, cancel_at_period_end: false },
        })
      : await tx.subscriptions.create({
          data: { user_id: transaction.user_id, plan_id: plan.id, status: waits ? 'scheduled' : 'active', current_period_start: startsAt, current_period_end: endsAt, metadata: { approved_transaction_id: transaction.id } },
        });

    await tx.subscription_periods.create({
      data: { subscription_id: subscription.id, payment_transaction_id: transaction.id, starts_at: startsAt, ends_at: endsAt, max_concurrent_raffles: terms.max_concurrent_raffles },
    });
    await tx.payment_transactions.update({ where: { id: transaction.id }, data: { subscription_id: subscription.id } });
    await recordAudit(
      { actorId: actor.id, actorRole: actor.role, action: instant ? 'payment.balance' : 'payment.approve', entityType: 'payment', entityId: transaction.id, data: { plan_id: plan.id, subscription_id: subscription.id, amount: fromCents(received), ...(received === due ? {} : { due: transaction.amount, refunded: fromCents(covers.excess) }), ...repeated } },
      tx,
    );

    await notify(tx, {
      userId: transaction.user_id,
      title: waits ? 'Plan pagado' : 'Suscripción activada',
      message: waits
        ? `${instant ? 'Pagaste con tu saldo.' : 'Verificamos tu pago.'} Tu plan ${terms.name} empieza el ${formatDate(startsAt)}, cuando termine lo que ya pagaste, y dura hasta el ${formatDate(endsAt)}.`
        : `${instant ? 'Pagaste con tu saldo.' : 'Verificamos tu pago.'} Tu plan ${terms.name} está activo hasta el ${formatDate(subscription.current_period_end)} y te inscribimos automáticamente en los sorteos para suscriptores que permite.`,
      type: 'success',
      actionUrl: '/app/planes',
      email: 'essential',
      dedupeKey: `payment-approved:${transaction.id}`,
    });

    return {
      kind: 'subscription' as const,
      transaction,
      subscription,
      rewardId: await promiseReferralReward(tx, transaction.user_id, transaction.id, Math.min(received, due)),
      message: waits ? `Pago aprobado. El plan ${terms.name} empieza el ${formatDate(startsAt)}.` : `Pago aprobado. Suscripción ${terms.name} activa.`,
    };
  }

  throw new ReviewError('Tipo de pago no reconocido; no se puede aprobar automáticamente.');
}

/** Lo que va después de confirmar. Si falla, el proceso automático lo completa. */
export async function afterFulfil(outcome: Awaited<ReturnType<typeof fulfil>>): Promise<void> {
  if (outcome.kind === 'subscription') await enrollSubscriptionInActiveRaffles(outcome.subscription.id);
  if ((outcome.kind === 'subscription' || outcome.kind === 'raffle') && outcome.rewardId) {
    await deliverReferralReward(outcome.rewardId).catch((error) => console.error('[referrals] no se pudo entregar la recompensa', error));
  }
}
