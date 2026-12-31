import { Prisma } from '@prisma/client';
import { recordAudit, type Actor } from '../audit';
import { notifyMany } from '../notify';
import { inProgress } from '../payments/purchase';
import { releaseDiscounts } from '../marketing/discounts';
import { NOT_EXCLUDED } from './exclude';
import { createRefund } from '../refunds/service';

type Tx = Prisma.TransactionClient;

/** Estados desde los que un sorteo todavía se puede cancelar */
export const CANCELABLE_STATUSES = ['active', 'verifying', 'closed'];

export class CancelError extends Error {}

/** Personas con boletos o pagos vigentes en el sorteo */
export async function raffleAudience(tx: Tx, raffleId: string): Promise<string[]> {
  const [entries, payments] = await Promise.all([
    tx.raffle_entries.findMany({ where: { raffle_id: raffleId, excluded_at: null }, distinct: ['user_id'], select: { user_id: true } }),
    tx.payment_transactions.findMany({
      where: { raffle_id: raffleId, OR: [{ status: { in: ['approved', 'completed'] } }, ...inProgress(new Date()).OR], ...NOT_EXCLUDED },
      distinct: ['user_id'],
      select: { user_id: true },
    }),
  ]);
  return Array.from(new Set([...entries, ...payments].map((row) => row.user_id)));
}

/**
 * Cancela un sorteo que aún no se ha realizado. Los pagos pendientes no se tocan:
 * alguien debe confirmar si el dinero llegó.
 */
export async function cancelRaffle(tx: Tx, { raffleId, reason, actor, now }: { raffleId: string; reason: string; actor: Actor; now: Date }): Promise<void> {
  const [raffle] = await tx.$queryRaw<Array<{ title: string; status: string }>>`
    SELECT title, status FROM raffles WHERE id = ${raffleId}::uuid FOR UPDATE
  `;
  if (!raffle) throw new CancelError('Sorteo no encontrado.');
  if (!CANCELABLE_STATUSES.includes(raffle.status)) throw new CancelError('Este sorteo ya no se puede cancelar.');

  await tx.raffles.update({ where: { id: raffleId }, data: { status: 'canceled', canceled_at: now, cancel_reason: reason } });
  await tx.raffle_draw_secrets.deleteMany({ where: { raffle_id: raffleId } });

  // Los descuentos usados vuelven con un plazo nuevo: la persona no los perdió por algo que hiciera
  const discounted = await tx.payment_transactions.findMany({ where: { raffle_id: raffleId, discount_redemptions: { some: { status: 'confirmed' } } }, select: { id: true } });
  await releaseDiscounts(tx, discounted.map((payment) => payment.id), { renew: true });

  const paid = await tx.payment_transactions.findMany({ where: { raffle_id: raffleId, status: { in: ['approved', 'completed'] }, ...NOT_EXCLUDED }, orderBy: [{ user_id: 'asc' }, { id: 'asc' }], select: { id: true } });
  // Por persona y en orden: dos sorteos cancelados a la vez no se bloquean entre sí al devolver saldo
  for (const { id } of paid) {
    await createRefund(tx, { transactionId: id, reason: `Se canceló el sorteo "${raffle.title}".`, actor });
  }

  await notifyMany(tx, await raffleAudience(tx, raffleId), {
    title: 'Sorteo cancelado',
    message: `El sorteo "${raffle.title}" se canceló. Motivo: ${reason} Si pagaste boletos, te devolveremos el dinero y los descuentos que usaste.`,
    type: 'warning',
    actionUrl: '/app/boletos?estado=terminados',
    email: 'essential',
    dedupeKey: `raffle-canceled:${raffleId}`,
  });
  await recordAudit({ actorId: actor.id, actorRole: actor.role, action: 'raffle.cancel', entityType: 'raffle', entityId: raffleId, data: { reason, from: raffle.status } }, tx);
}
