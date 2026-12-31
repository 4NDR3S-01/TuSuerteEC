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
import { recordAudit } from '../audit';
import { notify } from '../notify';
import { createRefund } from '../refunds/service';
import { releaseDiscounts } from '../marketing/discounts';
import { findMatches } from './duplicates';
import { fromCents, toCents } from './money';
import { ReviewError, afterFulfil, fulfil } from './fulfil';
import { MAX_RECEIVED_CENTS } from './received';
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
  resolvedBy?: ReviewError['resolvedBy'];
};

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
      const received = cleanReceived(params.receivedCents, toCents(transaction.amount));
      const matches = await requireExplanation(tx, transaction.id, adminComment);
      return fulfil(tx, transaction, { actor: reviewer, received, adminComment, matches, acceptPartial: params.acceptPartial });
    },
    { timeout: 30_000 },
  );

  await afterFulfil(outcome);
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
