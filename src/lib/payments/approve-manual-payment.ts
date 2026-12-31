'use server';

/**
 * Aprobación y rechazo de pagos manuales (transferencias y QR) por parte del personal autorizado.
 * Toda la operación ocurre en una transacción: el pago solo cambia de estado si sigue pendiente,
 * lo que impide aprobarlo dos veces aunque dos personas lo revisen al mismo tiempo.
 */

import { revalidatePath } from 'next/cache';
import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { AuthorizationError, requirePermission, type User } from '../auth/get-user';
import { can } from '../auth/roles';
import { recordAudit } from '../audit';
import { formatDate, formatPrice, plural } from '../format';
import { notify } from '../notify';
import { createRaffleEntries, enrollSubscriptionInActiveRaffles } from '../raffle/entries';
import { createRefund } from '../refunds/service';
import { releaseDiscounts } from '../marketing/discounts';
import { deliverReferralReward, promiseReferralReward } from '../marketing/referrals';
import { addPlanInterval } from '../subscriptions/period';
import { paidAhead, purchasedTerms } from '../subscriptions/terms';
import { findMatches } from './duplicates';
import { fromCents, toCents } from './money';
import { MAX_RECEIVED_CENTS, settle } from './received';
import { MANUAL_PAYMENT_TYPES } from './types';

export type ApprovePaymentParams = {
  transactionId: string;
  adminComment?: string;
  /** Lo que llegó al banco, en centavos. Sin indicarlo: el total exacto */
  receivedCents?: number;
  /** Llegó de menos: emitir solo los boletos cubiertos y devolver lo que sobre */
  acceptPartial?: boolean;
};

export type RejectPaymentParams = {
  transactionId: string;
  rejectionReason: string;
  /** El dinero sí llegó a la cuenta: hay que devolverlo */
  moneyReceived: boolean;
  /** Cuánto llegó, en centavos: es lo que se devuelve. Sin indicarlo: el total exacto */
  receivedCents?: number;
  adminComment?: string;
};

// Forma plana (sin unión discriminada) porque el proyecto compila con `strict: false`
type ReviewResult = {
  success: boolean;
  message?: string;
  error?: string;
  /** Otra persona lo resolvió antes: quien revisa puede seguir con el siguiente */
  resolvedBy?: { name: string; status: string };
};

class ReviewError extends Error {
  constructor(message: string, readonly resolvedBy?: ReviewResult['resolvedBy']) {
    super(message);
  }
}

const LATE_REASON = 'Tu compra ya no estaba disponible cuando enviaste el comprobante.';
const LATE_MESSAGE = 'Pago confirmado. La compra ya no estaba disponible: creamos la devolución.';

const RESOLVED_AS: Record<string, string> = { approved: 'aprobó', completed: 'aprobó', rejected: 'rechazó' };

type Tx = Prisma.TransactionClient;

function cleanComment(value: string | undefined) {
  const text = String(value ?? '').trim();
  if (text.length > 500) throw new ReviewError('El comentario supera los 500 caracteres.');
  return text || null;
}

function cleanReceived(value: number | undefined, due: number): number {
  if (value === undefined) return due;
  if (!Number.isInteger(value) || value <= 0 || value > MAX_RECEIVED_CENTS) throw new ReviewError('Indica el monto que llegó al banco, con hasta dos decimales.');
  return value;
}

/** Bloquea el pago y valida que se pueda revisar (pendiente, manual y de otra persona) */
async function lockPendingTransaction(tx: Tx, transactionId: string, reviewer: User) {
  const [locked] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM payment_transactions WHERE id = ${String(transactionId)}::uuid FOR UPDATE
  `;
  if (!locked) throw new ReviewError('Transacción no encontrada');

  const transaction = await tx.payment_transactions.findUniqueOrThrow({
    where: { id: locked.id },
    include: { payment_methods: { select: { type: true } }, reviewer: { select: { full_name: true } } },
  });

  if (!MANUAL_PAYMENT_TYPES.includes(transaction.payment_methods?.type ?? '')) {
    throw new ReviewError('Esta transacción no es una transferencia manual o pago QR');
  }
  if (transaction.status !== 'pending') {
    const name = transaction.reviewer?.full_name ?? 'Otra persona';
    throw new ReviewError(`${name} ya ${RESOLVED_AS[transaction.status] ?? 'resolvió'} este pago.`, { name, status: transaction.status });
  }
  // Separación de funciones: nadie aprueba ni rechaza sus propios pagos
  if (transaction.user_id === reviewer.id) {
    throw new ReviewError('No puedes revisar un pago propio. Pide a otra persona del equipo que lo haga.');
  }

  return transaction;
}

/**
 * Si otra solicitud usa la misma referencia o el mismo archivo, contar este dinero exige una explicación por escrito:
 * una sola transferencia no puede dar boletos dos veces, ni boletos y una devolución.
 */
async function requireExplanation(tx: Tx, transactionId: string, comment: string | null) {
  const matches = (await findMatches(tx, [transactionId])).get(transactionId) ?? [];
  if (matches.length > 0 && (comment ?? '').length < 10) {
    throw new ReviewError('Otra solicitud usa esta misma referencia o este mismo archivo. Comprueba en el banco que sean dos transferencias distintas y explícalo en el comentario interno.');
  }
  return matches.map((match) => match.id);
}

function revalidatePayments(raffleId?: string | null) {
  revalidatePath('/administrador', 'layout');
  revalidatePath('/staff', 'layout');
  revalidatePath('/app', 'layout');
  if (raffleId) revalidatePath(`/app/sorteos/${raffleId}`);
}

async function toReviewResult(fn: (reviewer: User) => Promise<{ message: string }>): Promise<ReviewResult> {
  try {
    const reviewer = await requirePermission('payments.review');
    const { message } = await fn(reviewer);
    return { success: true, message };
  } catch (error) {
    if (error instanceof ReviewError) return { success: false, error: error.message, ...(error.resolvedBy ? { resolvedBy: error.resolvedBy } : {}) };
    if (error instanceof AuthorizationError) return { success: false, error: error.message };
    console.error('[payments] review error:', error);
    return { success: false, error: 'No se pudo procesar la revisión. Intenta nuevamente.' };
  }
}

/**
 * Aprueba un pago manual.
 * - Boletos de sorteo: crea las participaciones solicitadas y las vincula al pago.
 * - Planes: crea (o renueva) la suscripción del usuario y lo inscribe en los sorteos activos.
 */
export async function approveManualPayment(params: ApprovePaymentParams): Promise<ReviewResult> {
  return toReviewResult((reviewer) => approve(params, reviewer));
}

/** Rechaza un pago manual con un motivo específico */
export async function rejectManualPayment(params: RejectPaymentParams): Promise<ReviewResult> {
  return toReviewResult((reviewer) => reject(params, reviewer));
}

async function approve(params: ApprovePaymentParams, reviewer: User) {
  const adminComment = cleanComment(params.adminComment);

  const outcome = await prisma.$transaction(
    async (tx) => {
      const transaction = await lockPendingTransaction(tx, params.transactionId, reviewer);
      const metadata = (transaction.metadata ?? {}) as Record<string, unknown>;
      const due = toCents(transaction.amount);
      const received = cleanReceived(params.receivedCents, due);
      const reviewData = { status: 'approved', reviewed_by: reviewer.id, reviewed_at: new Date(), admin_comment: adminComment, received_cents: received };
      const matches = await requireExplanation(tx, transaction.id, adminComment);
      const repeated = matches.length > 0 ? { repeated_with: matches } : {};

      await tx.discount_redemptions.updateMany({ where: { transaction_id: transaction.id, status: 'pending' }, data: { status: 'confirmed' } });

      /** Confirma que el dinero llegó, pero no da nada a cambio: se devuelve */
      const refundInstead = async (reason: string, detail: Record<string, unknown>, message: string) => {
        await tx.payment_transactions.update({ where: { id: transaction.id }, data: reviewData });
        const canceled = transaction.raffle_id !== null && (await tx.raffles.count({ where: { id: transaction.raffle_id, status: 'canceled' } })) > 0;
        await releaseDiscounts(tx, [transaction.id], { renew: canceled });
        await createRefund(tx, { transactionId: transaction.id, reason, actor: reviewer });
        await recordAudit(
          { actorId: reviewer.id, actorRole: reviewer.role, action: 'payment.approve', entityType: 'payment', entityId: transaction.id, data: { tickets: [], amount: fromCents(received), ...detail, ...repeated } },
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
        if (!covers.full && (!params.acceptPartial || tickets === 0)) {
          throw new ReviewError(tickets === 0 ? 'Lo que llegó no alcanza ni para un boleto. Devuélvelo todo.' : 'Llegó menos de lo que cuesta la compra. Elige si emites los boletos cubiertos o devuelves todo.');
        }

        await tx.payment_transactions.update({ where: { id: transaction.id }, data: { ...reviewData, metadata: { ...metadata, tickets_issued: tickets } as Prisma.InputJsonValue } });
        const difference = covers.full ? 'Pagaste más de lo que costaba tu compra.' : `Pagaste ${formatPrice(fromCents(received))} de ${formatPrice(transaction.amount)}: alcanzó para ${plural(tickets, 'boleto')} de ${ordered}.`;
        if (covers.excess > 0) await createRefund(tx, { transactionId: transaction.id, cents: covers.excess, reason: difference, actor: reviewer });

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
          title: covers.full ? 'Pago aprobado' : 'Pago aprobado en parte',
          message: `Tu pago para "${raffle.title}" fue verificado. ${covers.full ? '' : `${difference} `}${yours}`,
          type: 'success',
          actionUrl: '/app/boletos',
          email: 'essential',
          dedupeKey: `payment-approved:${transaction.id}`,
        });

        await recordAudit(
          { actorId: reviewer.id, actorRole: reviewer.role, action: 'payment.approve', entityType: 'payment', entityId: transaction.id, data: { tickets: numbers, amount: fromCents(received), ...(received === due ? {} : { due: transaction.amount, refunded: fromCents(covers.excess) }), ...repeated } },
          tx,
        );

        return {
          kind: 'raffle' as const,
          transaction,
          rewardId: await promiseReferralReward(tx, transaction.user_id, transaction.id, Math.min(received, due)),
          message: `${tickets === 1 ? `Pago aprobado. Boleto ${numbers[0]} emitido.` : `Pago aprobado. ${tickets} boletos emitidos.`}${covers.excess > 0 ? ` Creamos la devolución de ${formatPrice(fromCents(covers.excess))}.` : ''}`,
        };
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
        if (covers.excess > 0) await createRefund(tx, { transactionId: transaction.id, cents: covers.excess, reason: 'Pagaste más de lo que costaba tu plan.', actor: reviewer });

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
          { actorId: reviewer.id, actorRole: reviewer.role, action: 'payment.approve', entityType: 'payment', entityId: transaction.id, data: { plan_id: plan.id, subscription_id: subscription.id, amount: fromCents(received), ...(received === due ? {} : { due: transaction.amount, refunded: fromCents(covers.excess) }), ...repeated } },
          tx,
        );

        await notify(tx, {
          userId: transaction.user_id,
          title: waits ? 'Plan pagado' : 'Suscripción activada',
          message: waits
            ? `Verificamos tu pago. Tu plan ${terms.name} empieza el ${formatDate(startsAt)}, cuando termine lo que ya pagaste, y dura hasta el ${formatDate(endsAt)}.`
            : `Verificamos tu pago. Tu plan ${terms.name} está activo hasta el ${formatDate(subscription.current_period_end)} y te inscribimos automáticamente en los sorteos para suscriptores que permite.`,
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
    },
    { timeout: 30_000 },
  );

  if (outcome.kind === 'subscription') {
    await enrollSubscriptionInActiveRaffles(outcome.subscription.id);
    revalidatePath('/app', 'layout');
  }

  if (outcome.kind !== 'refund' && outcome.rewardId) {
    // El pago ya quedó aprobado: si falla, el proceso automático la entrega después
    await deliverReferralReward(outcome.rewardId).catch((error) => console.error('[referrals] no se pudo entregar la recompensa', error));
  }
  revalidatePayments(outcome.transaction.raffle_id);

  return { message: outcome.message };
}

async function reject(params: RejectPaymentParams, reviewer: User) {
  const reason = String(params.rejectionReason ?? '').trim();
  if (reason.length < 3 || reason.length > 300) {
    throw new ReviewError('Indica el motivo del rechazo (entre 3 y 300 caracteres).');
  }
  if (typeof params.moneyReceived !== 'boolean') {
    throw new ReviewError('Indica si el dinero llegó a la cuenta.');
  }
  const adminComment = cleanComment(params.adminComment);

  const transaction = await prisma.$transaction(async (tx) => {
    const transaction = await lockPendingTransaction(tx, params.transactionId, reviewer);
    const matches = params.moneyReceived ? await requireExplanation(tx, transaction.id, adminComment) : [];
    const received = params.moneyReceived ? cleanReceived(params.receivedCents, toCents(transaction.amount)) : null;

    await tx.payment_transactions.update({
      where: { id: transaction.id },
      data: {
        status: 'rejected',
        reviewed_by: reviewer.id,
        reviewed_at: new Date(),
        rejection_reason: reason,
        admin_comment: adminComment,
        money_received: params.moneyReceived,
        received_cents: received,
      },
    });

    // El código de descuento vuelve a estar disponible
    await releaseDiscounts(tx, [transaction.id]);

    await notify(tx, {
      userId: transaction.user_id,
      title: 'Pago no verificado',
      message: `No pudimos verificar tu pago. Motivo: ${reason}`,
      type: 'error',
      actionUrl: `/app/pagos/${transaction.id}`,
      email: 'essential',
      dedupeKey: `payment-rejected:${transaction.id}:${transaction.submitted_at?.toISOString() ?? ''}`,
    });

    await recordAudit(
      { actorId: reviewer.id, actorRole: reviewer.role, action: 'payment.reject', entityType: 'payment', entityId: transaction.id, data: { reason, money_received: params.moneyReceived, ...(received === null ? {} : { amount: fromCents(received) }), ...(matches.length > 0 ? { repeated_with: matches } : {}) } },
      tx,
    );
    if (params.moneyReceived) {
      await createRefund(tx, { transactionId: transaction.id, reason: `No aceptamos el pago: ${reason}`.replace(/\.?$/, '.'), actor: reviewer });
    }

    return transaction;
  });

  revalidatePayments(transaction.raffle_id);
  return { message: params.moneyReceived ? 'Pago rechazado. Creamos la devolución.' : 'Pago rechazado.' };
}
