import 'server-only';

import { releaseDiscounts } from '../marketing/discounts';
import { voidReferralRewards } from '../marketing/referrals';
import { Prisma } from '@prisma/client';
import { recordAudit } from '../audit';
import type { User } from '../auth/get-user';
import { BalanceError, creditedBy, moveBalance } from '../balance/ledger';
import { TOPUP, paidWithBalance } from '../balance/method';
import { prisma } from '../db';
import { formatPrice } from '../format';
import { notify } from '../notify';
import { isUuid } from '../queries/page';
import { EXCLUDABLE_STATUSES } from '../raffle/exclude';
import { createRefund } from '../refunds/service';
import { paidAhead } from '../subscriptions/terms';
import { referenceAlreadyUsed } from './duplicates';
import { fromCents, toCents } from './money';
import { MAX_RECEIVED_CENTS, receivedOf } from './received';
import { stillFits } from './requests';

/**
 * «Corregir un pago»: lo que la administración puede cambiar después de una revisión equivocada.
 * Nada se borra: cada corrección queda en `payment_corrections` con el antes, el después y el motivo.
 */

type Tx = Prisma.TransactionClient;

/** Error con mensaje apto para mostrar */
export class CorrectionError extends Error {}

export type Correction = {
  transactionId: string;
  /** `updated_at` del pago que se vio en pantalla: si otra persona lo cambió después, no se aplica */
  version: string;
  reason: string;
} & (
  | { kind: 'void'; /** El dinero sí llegó: se devuelve */ moneyReceived: boolean }
  | { kind: 'reopen' }
  | { kind: 'amount'; receivedCents: number }
);

const INCLUDE = {
  refunds: { orderBy: { created_at: 'desc' } },
  raffles: { select: { title: true, status: true } },
  raffle_entries: { where: { excluded_at: null }, select: { id: true, ticket_number: true } },
  subscription_period: true,
} satisfies Prisma.payment_transactionsInclude;
type Payment = Prisma.payment_transactionsGetPayload<{ include: typeof INCLUDE }>;

const isApproved = (payment: Payment) => ['approved', 'completed'].includes(payment.status);
const openRefunds = (payment: Payment) => payment.refunds.filter((refund) => refund.status !== 'dismissed');

/** Resumen que se guarda antes y después */
function snapshot(payment: Payment) {
  return {
    status: payment.status, money_received: payment.money_received, received_cents: payment.received_cents, rejection_reason: payment.rejection_reason,
    reviewed_by: payment.reviewed_by, reviewed_at: payment.reviewed_at?.toISOString() ?? null, subscription_id: payment.subscription_id,
    tickets: payment.raffle_entries.map((entry) => entry.ticket_number),
    refunds: payment.refunds.map((refund) => ({ id: refund.id, amount: refund.amount, status: refund.status })),
  };
}

export async function correctPayment(actor: User, input: Correction): Promise<{ message: string }> {
  if (!isUuid(input.transactionId)) throw new CorrectionError('Pago no encontrado.');
  const reason = String(input.reason ?? '').trim();
  if (reason.length < 10 || reason.length > 300) throw new CorrectionError('Explica el motivo (entre 10 y 300 caracteres). Queda registrado.');

  return prisma.$transaction(
    async (tx) => {
      const found = await tx.payment_transactions.findUnique({ where: { id: input.transactionId }, select: { raffle_id: true } });
      if (!found) throw new CorrectionError('Pago no encontrado.');
      // Primero el sorteo, como al cancelar o excluir: así ninguna de las dos espera a la otra para siempre
      if (found.raffle_id) await tx.$queryRaw`SELECT id FROM raffles WHERE id = ${found.raffle_id}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM payment_transactions WHERE id = ${input.transactionId}::uuid FOR UPDATE`;
      const load = () => tx.payment_transactions.findUniqueOrThrow({ where: { id: input.transactionId }, include: INCLUDE });
      const payment = await load();

      if (payment.user_id === actor.id) throw new CorrectionError('No puedes corregir un pago propio. Pide a otro administrador que lo haga.');
      if (payment.updated_at.toISOString() !== input.version) throw new CorrectionError('Este pago cambió mientras lo revisabas. Actualiza la página y mira cómo quedó.');

      const notice = input.kind === 'void' ? await voidApproval(tx, payment, actor, reason, input.moneyReceived)
        : input.kind === 'reopen' ? await reopen(tx, payment, actor)
        : input.kind === 'amount' ? await correctAmount(tx, payment, actor, input.receivedCents)
        : null;
      if (!notice) throw new CorrectionError('Elige qué quieres corregir.');

      const corrected = await tx.payment_corrections.create({
        data: { transaction_id: payment.id, kind: input.kind, reason, actor_id: actor.id, before: snapshot(payment), after: snapshot(await load()) },
        select: { id: true },
      });
      await recordAudit({ actorId: actor.id, actorRole: actor.role, action: 'payment.correct', entityType: 'payment', entityId: payment.id, data: { kind: input.kind, reason, correction_id: corrected.id } }, tx);
      if (notice.message) {
        await notify(tx, {
          userId: payment.user_id, title: 'Corregimos un pago tuyo', message: notice.message, type: 'info',
          actionUrl: `/app/pagos/${payment.id}`, email: 'essential', dedupeKey: `payment-corrected:${corrected.id}`,
        });
      }
      return { message: notice.done };
    },
    { timeout: 30_000 },
  );
}

type Notice = { /** Para la persona; vacío si no cambia nada para ella */ message: string | null; /** Para quien corrige */ done: string };

const nameOf = (payment: Payment) => (payment.transaction_type === TOPUP ? 'tu recarga' : payment.raffles ? `"${payment.raffles.title}"` : 'tu plan');

/** El pago se aprobó por error: quita lo que dio y, si el dinero llegó, lo devuelve */
async function voidApproval(tx: Tx, payment: Payment, actor: User, reason: string, moneyReceived: boolean): Promise<Notice> {
  if (!isApproved(payment)) throw new CorrectionError('Solo se anula un pago aprobado.');
  if (typeof moneyReceived !== 'boolean') throw new CorrectionError('Indica si el dinero llegó a la cuenta.');
  if (!moneyReceived && paidWithBalance(payment)) throw new CorrectionError('Se pagó con saldo: ese dinero sí es de la persona y vuelve a su saldo.');
  if (!moneyReceived && payment.refunds.some((refund) => refund.status === 'paid')) {
    throw new CorrectionError('Ya devolvimos dinero de este pago, así que no puede quedar como no recibido.');
  }
  if (payment.raffle_entries.length > 0) {
    if (!EXCLUDABLE_STATUSES.includes(payment.raffles!.status) && payment.raffles!.status !== 'canceled') {
      throw new CorrectionError('La lista de boletos de este sorteo ya se cerró: no se pueden quitar.');
    }
    await tx.raffle_entries.updateMany({ where: { id: { in: payment.raffle_entries.map((entry) => entry.id) } }, data: { excluded_at: new Date(), excluded_reason: reason, voided: true } });
  }
  if (payment.transaction_type === 'subscription') await endPlan(tx, payment, reason);
  const credited = payment.transaction_type === TOPUP ? await creditedBy(tx, payment.id) : 0;
  if (credited > 0) await correctCredit(tx, payment, actor, -credited);

  await releaseDiscounts(tx, [payment.id]);
  await voidReferralRewards(tx, [payment.id]);
  await tx.payment_transactions.update({
    where: { id: payment.id },
    data: { status: 'rejected', rejection_reason: reason, money_received: moneyReceived, received_cents: moneyReceived ? receivedOf(payment) : null, subscription_id: null },
  });
  if (moneyReceived) {
    await createRefund(tx, { transactionId: payment.id, reason: 'Anulamos tu pago.', actor });
  } else {
    await dismissOpen(tx, payment, actor, 'Revisamos el banco y ese dinero no nos llegó.');
  }
  const lost = credited > 0 ? `Quitamos ${formatPrice(fromCents(credited))} de tu saldo. ` : payment.raffle_entries.length > 0 ? 'Sus boletos ya no participan. ' : payment.transaction_type === 'subscription' ? 'El plan que pagaba ya no está activo. ' : '';
  return {
    message: `Anulamos tu pago de ${nameOf(payment)}. Motivo: ${reason.replace(/\.?$/, '.')} ${lost}${moneyReceived ? (paidWithBalance(payment) ? 'El dinero ya está en tu saldo.' : 'Te devolveremos el dinero.') : 'Si ya transferiste, envía el comprobante correcto.'}`,
    done: moneyReceived ? (paidWithBalance(payment) ? 'Aprobación anulada. El dinero volvió a su saldo.' : 'Aprobación anulada. Creamos la devolución.') : 'Aprobación anulada.',
  };
}

/** Ajusta lo que acreditó una recarga. El saldo nunca queda negativo: si ya lo gastó, primero hay que deshacer esas compras. */
async function correctCredit(tx: Tx, payment: Payment, actor: User, cents: number): Promise<void> {
  try {
    await moveBalance(tx, { userId: payment.user_id, cents, kind: 'correction', key: `correction:${payment.id}:${payment.updated_at.toISOString()}`, transactionId: payment.id, actorId: actor.id });
  } catch (error) {
    if (error instanceof BalanceError) throw new CorrectionError(`La persona ya usó parte de esta recarga. ${error.message} Anula primero lo que compró con ese saldo.`);
    throw error;
  }
}

/** Termina hoy el período que dio este pago. Solo el último: uno intermedio movería los que siguen. */
async function endPlan(tx: Tx, payment: Payment, reason: string): Promise<void> {
  // La misma espera que al aprobar planes
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`plan:${payment.user_id}`}))`;
  const period = await tx.subscription_periods.findUnique({ where: { payment_transaction_id: payment.id } });
  if (!period) throw new CorrectionError('Este plan es de antes de que guardáramos los períodos y no se puede anular desde aquí.');
  const now = new Date();
  const last = await tx.subscriptions.findFirst({ where: { user_id: payment.user_id, ...paidAhead(now) }, orderBy: { current_period_end: 'desc' }, select: { current_period_end: true } });
  if (last && last.current_period_end! > period.ends_at) throw new CorrectionError('Hay otro plan pagado después de este. Anula primero ese pago.');

  const endsAt = period.ends_at <= now ? period.ends_at : period.starts_at > now ? period.starts_at : now;
  await tx.subscription_periods.update({ where: { id: period.id }, data: { ends_at: endsAt, payment_transaction_id: null } });
  const ended = endsAt <= now || (await tx.subscription_periods.count({ where: { subscription_id: period.subscription_id, id: { not: period.id } } })) === 0;
  await tx.subscriptions.update({ where: { id: period.subscription_id }, data: { current_period_end: endsAt, ...(ended ? { status: 'expired' } : {}) } });
  if (!ended) return;

  // Sin plan, sus boletos gratis salen de los sorteos que aún no cierran su lista
  const raffles = await tx.raffles.findMany({
    where: { status: { in: EXCLUDABLE_STATUSES }, raffle_entries: { some: { subscription_id: period.subscription_id, excluded_at: null } } }, orderBy: { id: 'asc' }, select: { id: true },
  });
  for (const { id } of raffles) {
    const [{ status }] = await tx.$queryRaw<Array<{ status: string }>>`SELECT status FROM raffles WHERE id = ${id}::uuid FOR UPDATE`;
    if (!EXCLUDABLE_STATUSES.includes(status)) continue;
    await tx.raffle_entries.updateMany({
      where: { raffle_id: id, subscription_id: period.subscription_id, entry_source: 'subscription', excluded_at: null },
      data: { excluded_at: now, excluded_reason: reason, voided: true },
    });
  }
}

/** El rechazo fue un error: vuelve a la lista por revisar */
async function reopen(tx: Tx, payment: Payment, actor: User): Promise<Notice> {
  if (payment.status !== 'rejected') throw new CorrectionError('Solo se vuelve a revisar un pago rechazado.');
  if (payment.refunds.some((refund) => refund.status === 'paid')) throw new CorrectionError('Ya devolvimos este dinero: el pago no se puede volver a revisar.');

  const buyer = await tx.profiles.findUniqueOrThrow({ where: { id: payment.user_id }, select: { id: true, role: true, user: { select: { suspended_at: true } } } });
  await dismissOpen(tx, payment, actor, 'Vamos a revisar tu pago otra vez.');
  // Mientras figura como rechazado, para que no se encuentre a sí mismo
  await tx.payment_transactions.update({ where: { id: payment.id }, data: { money_received: false } });
  if (payment.receipt_reference && (await referenceAlreadyUsed(tx, payment.payment_method_id, payment.receipt_reference))) {
    throw new CorrectionError('Otro pago usa ahora la misma referencia. Resuelve primero ese.');
  }
  const fits = await stillFits(tx, { id: buyer.id, role: buyer.role, suspended: Boolean(buyer.user?.suspended_at) }, payment, new Date());
  if (fits) await tx.discount_redemptions.updateMany({ where: { transaction_id: payment.id }, data: { status: 'pending' } });
  await tx.payment_transactions.update({
    where: { id: payment.id },
    data: { status: 'pending', is_late: !fits, submitted_at: new Date(), reviewed_at: null, reviewed_by: null, rejection_reason: null, money_received: null, received_cents: null },
  });
  return {
    message: `Volveremos a revisar tu pago de ${nameOf(payment)}. No tienes que hacer nada: te avisaremos el resultado.`,
    done: fits ? 'El pago volvió a la lista por revisar.' : 'El pago volvió a la lista. La compra ya no cabe: al aprobarlo se devuelve el dinero.',
  };
}

/** Se anotó mal lo que llegó. La diferencia va a una devolución, o la reduce. */
async function correctAmount(tx: Tx, payment: Payment, actor: User, receivedCents: number): Promise<Notice> {
  if (paidWithBalance(payment)) throw new CorrectionError('Se pagó con saldo: el monto no se corrige. Si hace falta, anula la compra.');
  if (!isApproved(payment) && !payment.money_received) throw new CorrectionError('Este pago figura como no recibido. Vuelve a revisarlo.');
  if (!Number.isInteger(receivedCents) || receivedCents <= 0 || receivedCents > MAX_RECEIVED_CENTS) throw new CorrectionError('Indica el monto que llegó al banco, con hasta dos decimales.');
  const difference = receivedCents - receivedOf(payment);
  if (difference === 0) throw new CorrectionError('Ese es el monto que ya está registrado.');
  await tx.payment_transactions.update({ where: { id: payment.id }, data: { received_cents: receivedCents } });

  // En una recarga, la diferencia va al saldo, salvo que haya una devolución abierta que ajustar
  if (payment.transaction_type === TOPUP && isApproved(payment) && openRefunds(payment).length === 0) {
    await correctCredit(tx, payment, actor, difference);
    return {
      message: `Nos llegaron ${formatPrice(fromCents(receivedCents))} por tu recarga, no ${formatPrice(fromCents(receivedOf(payment)))}. Ajustamos tu saldo.`,
      done: `Monto corregido. ${difference > 0 ? 'Sumamos' : 'Quitamos'} ${formatPrice(fromCents(Math.abs(difference)))} ${difference > 0 ? 'a' : 'de'} su saldo.`,
    };
  }

  if (difference > 0) {
    await createRefund(tx, { transactionId: payment.id, cents: difference, reason: 'Corregimos el monto que nos llegó: pagaste más de lo registrado.', actor });
    return { message: null, done: `Monto corregido. Creamos la devolución de ${formatPrice(fromCents(difference))}.` };
  }

  let missing = -difference;
  const reducible = payment.refunds.filter((refund) => ['requested', 'ready'].includes(refund.status));
  if (reducible.reduce((sum, refund) => sum + toCents(refund.amount), 0) < missing) {
    throw new CorrectionError(isApproved(payment) ? 'Con ese monto no alcanza para lo que ya se entregó. Anula la aprobación y revísalo de nuevo.' : 'Ya devolvimos más que ese monto.');
  }
  for (const refund of reducible) {
    if (missing === 0) break;
    const left = Math.max(0, toCents(refund.amount) - missing);
    missing -= toCents(refund.amount) - left;
    // La fecha nueva impide pagar el monto anterior desde una pantalla vieja
    const changed = await tx.refunds.updateMany({
      where: { id: refund.id, status: refund.status, amount: refund.amount },
      data: left === 0 ? { status: 'dismissed', dismiss_reason: 'Corregimos el monto que nos llegó.', processed_by: actor.id } : { amount: fromCents(left), ...(refund.status === 'ready' ? { ready_at: new Date() } : {}) },
    });
    if (changed.count === 0) throw new CorrectionError('Alguien procesó la devolución en este momento. Actualiza la página.');
  }
  return {
    message: `Nos llegaron ${formatPrice(fromCents(receivedCents))} por tu pago de ${nameOf(payment)}, no ${formatPrice(fromCents(receivedOf(payment)))}. Ajustamos tu devolución.`,
    done: 'Monto corregido. La devolución se ajustó.',
  };
}

async function dismissOpen(tx: Tx, payment: Payment, actor: User, reason: string): Promise<void> {
  const open = openRefunds(payment);
  if (open.length === 0) return;
  const closed = await tx.refunds.updateMany({ where: { id: { in: open.map((refund) => refund.id) }, status: { in: ['requested', 'ready'] } }, data: { status: 'dismissed', dismiss_reason: reason, processed_by: actor.id } });
  if (closed.count !== open.length) throw new CorrectionError('Alguien procesó la devolución en este momento. Actualiza la página.');
}
