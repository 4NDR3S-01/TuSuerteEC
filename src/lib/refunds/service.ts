import { Prisma } from '@prisma/client';
import { recordAudit, type Actor } from '../audit';
import { prisma } from '../db';
import { formatPrice } from '../format';
import { forEachIsolated } from '../isolate';
import { notify, notifyTeam } from '../notify';
import { fromCents, toCents } from '../payments/money';
import { receivedOf } from '../payments/received';

type Tx = Prisma.TransactionClient;

const DAY_MS = 86_400_000;

/** Días sin datos bancarios: dos recordatorios al participante y después una tarea para el equipo */
const REMINDER_DAYS = [3, 10, 14];
export const TEAM_STAGE = REMINDER_DAYS.length;

/**
 * Registra que hay que devolver dinero de un pago: `cents`, o todo lo que falte devolver. Nunca más de lo recibido.
 * Devuelve `null` si ya no queda nada por devolver. Una devolución descartada cuenta: esa decisión ya se tomó.
 */
export async function createRefund(
  tx: Tx,
  { transactionId, reason, actor, cents }: { transactionId: string; reason: string; actor: Actor; cents?: number },
): Promise<{ id: string } | null> {
  // Dos devoluciones del mismo pago se calculan una después de la otra
  await tx.$queryRaw`SELECT id FROM payment_transactions WHERE id = ${transactionId}::uuid FOR UPDATE`;
  const { received_cents, amount: due, refunds, ...payment } = await tx.payment_transactions.findUniqueOrThrow({
    where: { id: transactionId },
    select: { user_id: true, raffle_id: true, amount: true, currency: true, received_cents: true, refunds: { select: { amount: true } } },
  });
  const left = receivedOf({ received_cents, amount: due }) - refunds.reduce((sum, refund) => sum + toCents(refund.amount), 0);
  const amount = fromCents(Math.min(left, cents ?? left));
  if (amount <= 0) return null;

  const refund = await tx.refunds.create({ data: { transaction_id: transactionId, reason, amount, ...payment }, select: { id: true } });

  await notify(tx, {
    userId: payment.user_id,
    title: 'Tienes una devolución pendiente',
    message: `Te devolveremos ${formatPrice(amount, payment.currency)}. Motivo: ${reason} Indícanos la cuenta bancaria a tu nombre donde quieres recibirlo.`,
    actionUrl: `/app/pagos/${transactionId}`,
    email: 'essential',
    dedupeKey: `refund-created:${refund.id}`,
  });
  await recordAudit(
    { actorId: actor.id, actorRole: actor.role, action: 'refund.create', entityType: 'refund', entityId: refund.id, data: { transaction_id: transactionId, amount, reason } },
    tx,
  );
  return refund;
}

/** Recuerda a quien no ha dado su cuenta bancaria. Una devolución nunca caduca. */
export async function remindMissingAccounts(now: Date): Promise<void> {
  const due = await prisma.refunds.findMany({
    where: {
      status: 'requested',
      OR: REMINDER_DAYS.map((days, stage) => ({ reminders_sent: stage, created_at: { lte: new Date(now.getTime() - days * DAY_MS) } })),
    },
    select: { id: true, user_id: true, transaction_id: true, amount: true, currency: true, created_at: true, reminders_sent: true },
  });

  await forEachIsolated(due, async (refund) => {
    // Si el sistema estuvo detenido, solo cuenta la etapa más reciente
    const age = now.getTime() - refund.created_at.getTime();
    const stage = REMINDER_DAYS.filter((days) => age >= days * DAY_MS).length;
    const amount = formatPrice(refund.amount, refund.currency);

    await prisma.$transaction(async (tx) => {
      const claimed = await tx.refunds.updateMany({
        where: { id: refund.id, status: 'requested', reminders_sent: refund.reminders_sent },
        data: { reminders_sent: stage },
      });
      if (claimed.count === 0) return;

      if (stage < TEAM_STAGE) {
        await notify(tx, {
          userId: refund.user_id,
          title: 'Falta tu cuenta para la devolución',
          message: `Tenemos ${amount} para devolverte. Indícanos la cuenta bancaria a tu nombre donde quieres recibirlo.`,
          type: 'warning',
          actionUrl: `/app/pagos/${refund.transaction_id}`,
          email: 'essential',
          dedupeKey: `refund-account:${refund.id}:${stage}`,
        });
      } else {
        await notifyTeam(tx, 'refunds.manage', {
          title: 'Devolución sin datos bancarios',
          message: `Un participante no ha indicado su cuenta para devolverle ${amount}. Contáctalo.`,
          actionUrl: '/administrador/dinero/devoluciones',
          dedupeKey: `refund-account:${refund.id}:${stage}`,
        });
      }
    });
  });
}
