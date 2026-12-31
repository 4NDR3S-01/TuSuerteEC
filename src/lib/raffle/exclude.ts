import { Prisma } from '@prisma/client';
import { recordAudit, type Actor } from '../audit';
import { notify } from '../notify';
import { releaseDiscounts } from '../marketing/discounts';
import { voidReferralRewards } from '../marketing/referrals';
import { createRefund } from '../refunds/service';

type Tx = Prisma.TransactionClient;

/** Error con mensaje apto para mostrar */
export class ExclusionError extends Error {}

/** Mientras la lista de boletos no está fija */
export const EXCLUDABLE_STATUSES = ['active', 'verifying'];

/** Pagos que dieron boletos excluidos: su devolución ya se decidió al excluir */
export const NOT_EXCLUDED = { raffle_entries: { none: { excluded_at: { not: null }, voided: false } } } satisfies Prisma.payment_transactionsWhereInput;

export async function isExcluded(tx: Tx, raffleId: string, userId: string): Promise<boolean> {
  return (await tx.raffle_entries.count({ where: { raffle_id: raffleId, user_id: userId, excluded_at: { not: null }, voided: false } })) > 0;
}

/** Quita a una persona de un sorteo antes del cierre. Los números quedan usados: nadie más los recibe. */
export async function excludeEntries(
  tx: Tx,
  { raffleId, userId, reason, refund, actor, now }: { raffleId: string; userId: string; reason: string; refund: boolean; actor: Actor; now: Date },
): Promise<void> {
  // Con el sorteo bloqueado, el cierre espera o ya ocurrió
  const [raffle] = await tx.$queryRaw<Array<{ title: string; status: string }>>`SELECT title, status FROM raffles WHERE id = ${raffleId}::uuid FOR UPDATE`;
  if (!raffle) throw new ExclusionError('Sorteo no encontrado.');
  if (!EXCLUDABLE_STATUSES.includes(raffle.status)) throw new ExclusionError('La lista de boletos ya se cerró: no se puede excluir a nadie.');
  if (actor.id && (await tx.raffle_entries.count({ where: { raffle_id: raffleId, user_id: actor.id } })) > 0) {
    throw new ExclusionError('No puedes excluir a nadie de un sorteo en el que participas. Pide a otro administrador que lo revise.');
  }

  const excluded = await tx.raffle_entries.updateMany({ where: { raffle_id: raffleId, user_id: userId, excluded_at: null }, data: { excluded_at: now, excluded_reason: reason } });
  if (excluded.count === 0) throw new ExclusionError('Esta persona no tiene boletos en juego en este sorteo.');

  if (refund) {
    const paid = await tx.payment_transactions.findMany({ where: { raffle_id: raffleId, user_id: userId, status: { in: ['approved', 'completed'] } }, select: { id: true } });
    const ids = paid.map((payment) => payment.id);
    await releaseDiscounts(tx, ids);
    await voidReferralRewards(tx, ids);
    for (const transactionId of ids) await createRefund(tx, { transactionId, reason: `Te excluimos del sorteo "${raffle.title}".`, actor });
  }

  await notify(tx, {
    userId,
    title: 'Te excluimos de un sorteo',
    message: `Tus boletos de "${raffle.title}" ya no participan. Motivo: ${reason.replace(/\.?$/, '.')} ${refund ? 'Te devolveremos lo que pagaste.' : ''} Si crees que es un error, contáctanos.`.replace(/ {2,}/g, ' '),
    type: 'warning',
    actionUrl: '/app/boletos',
    email: 'essential',
    dedupeKey: `raffle-excluded:${raffleId}:${userId}:${now.toISOString()}`,
  });
  await recordAudit({ actorId: actor.id, actorRole: actor.role, action: 'raffle.exclude', entityType: 'raffle', entityId: raffleId, data: { user_id: userId, reason, tickets: excluded.count, refund } }, tx);
}
