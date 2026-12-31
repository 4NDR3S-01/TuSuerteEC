import { Prisma, type raffles } from '@prisma/client';
import { SYSTEM_ACTOR, recordAudit } from '../audit';
import { prisma } from '../db';
import { formatDateTime, plural } from '../format';
import { notifyMany, notifyTeam } from '../notify';
import { awaitingProof } from '../payments/purchase';
import { getRaffleSettings } from '../settings';
import { cancelRaffle, raffleAudience } from './cancel';
import { closingOutcome } from './goal';
import { raffleSales } from './sales';
import { DrawIntegrityError, closeRaffle, executeRaffleDraw } from './raffle-algorithm';

type Tx = Prisma.TransactionClient;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** El compromiso de la semilla se publica al menos este tiempo antes del sorteo */
export const MIN_COMMITMENT_MS = HOUR_MS;

export type AdvanceOutcome = 'none' | 'verifying' | 'waiting_review' | 'postponed' | 'closed' | 'canceled' | 'drawn' | 'completed';

/**
 * Da el siguiente paso que corresponda a un sorteo según sus datos y la hora (uno por llamada).
 * Bloquea la fila y vuelve a leerla, así que se puede llamar varias veces o en paralelo sin repetir pasos.
 */
export async function advanceRaffle(raffleId: string, now: Date): Promise<AdvanceOutcome> {
  const outcome = await prisma.$transaction(
    async (tx): Promise<AdvanceOutcome | 'draw'> => {
      await tx.$queryRaw`SELECT id FROM raffles WHERE id = ${raffleId}::uuid FOR UPDATE`;
      const raffle = await tx.raffles.findUnique({ where: { id: raffleId } });
      if (!raffle || raffle.automation_paused_at) return 'none';

      switch (raffle.status) {
        case 'active':
          return raffle.end_date && raffle.end_date <= now ? endSale(tx, raffle) : 'none';
        case 'verifying':
          return settleSale(tx, raffle, now);
        case 'closed':
          return raffle.draw_date && raffle.draw_date <= now ? 'draw' : 'none';
        case 'drawn':
          return completeIfResolved(tx, raffle);
        default:
          return 'none';
      }
    },
    { timeout: 60_000 },
  );
  return outcome === 'draw' ? draw(raffleId, now) : outcome;
}

async function endSale(tx: Tx, raffle: raffles): Promise<AdvanceOutcome> {
  await tx.raffles.update({ where: { id: raffle.id }, data: { status: 'verifying' } });
  await recordAudit({ actorRole: SYSTEM_ACTOR.role, action: 'raffle.sale_end', entityType: 'raffle', entityId: raffle.id }, tx);
  return 'verifying';
}

/** Decide qué pasa al terminar la revisión: cerrar, postergar o cancelar */
async function settleSale(tx: Tx, raffle: raffles, now: Date): Promise<AdvanceOutcome> {
  const settings = await getRaffleSettings();
  const reviewHours = raffle.review_hours ?? settings.reviewHours;
  // Los que llegaron fuera de plazo no dan boletos: no detienen el sorteo
  const [pending, unfinished] = await Promise.all([
    tx.payment_transactions.count({ where: { raffle_id: raffle.id, status: 'pending', is_late: false } }),
    tx.payment_transactions.count({ where: { raffle_id: raffle.id, ...awaitingProof(now) } }),
  ]);

  if (pending > 0) {
    if (now.getTime() > raffle.end_date!.getTime() + reviewHours * HOUR_MS) {
      await notifyTeam(tx, 'payments.review', {
        title: 'Urgente: pagos sin revisar detienen un sorteo',
        message: `El sorteo "${raffle.title}" no puede continuar: ${pending === 1 ? 'queda' : 'quedan'} ${plural(pending, 'pago')} por revisar y el plazo ya terminó.`,
        actionUrl: '/staff/pagos',
        dedupeKey: `review-late:${raffle.id}:${raffle.postponed_count}`,
      });
    }
    return 'waiting_review';
  }
  // Alguien empezó su compra justo antes del cierre: tiene unos minutos para enviar el comprobante
  if (unfinished > 0) return 'waiting_review';

  const [sales, valid] = await Promise.all([
    raffleSales(tx, [raffle.id]).then((found) => found.get(raffle.id)!),
    tx.raffle_entries.count({
      where: {
        raffle_id: raffle.id,
        excluded_at: null,
        ...(raffle.entry_mode === 'subscribers_only' ? { entry_source: 'subscription' } : {}),
        ...(raffle.entry_mode === 'tickets_only' ? { entry_source: 'manual_purchase' } : {}),
      },
    }),
  ]);
  const { outcome, reached } = closingOutcome({ entryMode: raffle.entry_mode, sales, goal: raffle, entries: valid, postponedCount: raffle.postponed_count });

  if (outcome === 'draw') return closeSale(tx, raffle, now);
  if (outcome === 'postpone') return postpone(tx, raffle, now, reviewHours, raffle.postpone_days ?? settings.postponeDays);

  await cancelRaffle(tx, {
    raffleId: raffle.id,
    reason: !reached ? 'No se alcanzó la meta mínima después de la postergación.' : 'No hubo participantes suficientes después de la postergación.',
    actor: SYSTEM_ACTOR,
    now,
  });
  return 'canceled';
}

async function closeSale(tx: Tx, raffle: raffles, now: Date): Promise<AdvanceOutcome> {
  await closeRaffle(tx, raffle.id, SYSTEM_ACTOR, now);

  const earliest = new Date(now.getTime() + MIN_COMMITMENT_MS);
  if (!raffle.draw_date || raffle.draw_date < earliest) {
    await tx.raffles.update({ where: { id: raffle.id }, data: { draw_date: earliest } });
    await notifyMany(tx, await raffleAudience(tx, raffle.id), {
      title: 'Nueva hora del sorteo',
      message: `Terminamos de verificar los pagos de "${raffle.title}". El sorteo será el ${formatDateTime(earliest)}.`,
      actionUrl: `/sorteos/${raffle.id}`,
      email: 'raffles',
      dedupeKey: `draw-moved:${raffle.id}:${earliest.toISOString()}`,
      expiresAt: earliest,
    });
  }
  return 'closed';
}

async function postpone(tx: Tx, raffle: raffles, now: Date, reviewHours: number, days: number): Promise<AdvanceOutcome> {
  const previousEnd = raffle.end_date!;
  // Conserva la hora original; si el sistema estuvo detenido y esa fecha también pasó, cuenta desde ahora
  let end = new Date(previousEnd.getTime() + days * DAY_MS);
  if (end.getTime() < now.getTime() + DAY_MS) end = new Date(now.getTime() + days * DAY_MS);
  const gap = raffle.draw_date ? raffle.draw_date.getTime() - previousEnd.getTime() : reviewHours * HOUR_MS + MIN_COMMITMENT_MS;
  const drawDate = new Date(end.getTime() + gap);

  await tx.raffles.update({
    where: { id: raffle.id },
    data: { status: 'active', postponed_count: { increment: 1 }, end_date: end, draw_date: drawDate },
  });
  // Quien guardó el sorteo vuelve a recibir el recordatorio de cierre
  await tx.raffle_favorites.updateMany({ where: { raffle_id: raffle.id }, data: { reminded_at: null } });
  await notifyMany(tx, await raffleAudience(tx, raffle.id), {
    title: 'Sorteo postergado',
    message: `"${raffle.title}" todavía no alcanza su meta. Las participaciones siguen abiertas hasta el ${formatDateTime(end)} y el sorteo será el ${formatDateTime(drawDate)}. Tus boletos siguen valiendo. Es la única postergación: si tampoco se alcanza, se cancela y devolvemos el dinero.`,
    type: 'warning',
    actionUrl: `/sorteos/${raffle.id}`,
    email: 'essential',
    dedupeKey: `raffle-postponed:${raffle.id}`,
    expiresAt: drawDate,
  });
  await recordAudit(
    { actorRole: SYSTEM_ACTOR.role, action: 'raffle.postpone', entityType: 'raffle', entityId: raffle.id, data: { from: previousEnd, to: end, draw_date: drawDate } },
    tx,
  );
  return 'postponed';
}

/** Finaliza el sorteo cuando ningún puesto queda en curso (entregado o sin suplentes) */
async function completeIfResolved(tx: Tx, raffle: raffles): Promise<AdvanceOutcome> {
  const [total, open] = await Promise.all([
    tx.winners.count({ where: { raffle_id: raffle.id } }),
    tx.winners.count({ where: { raffle_id: raffle.id, status: { notIn: ['prize_delivered', 'forfeited'] } } }),
  ]);
  if (total === 0 || open > 0) return 'none';
  await tx.raffles.update({ where: { id: raffle.id }, data: { status: 'completed' } });
  await recordAudit({ actorRole: SYSTEM_ACTOR.role, action: 'raffle.complete', entityType: 'raffle', entityId: raffle.id }, tx);
  return 'completed';
}

async function draw(raffleId: string, now: Date): Promise<AdvanceOutcome> {
  try {
    await executeRaffleDraw(raffleId, SYSTEM_ACTOR, now);
    return 'drawn';
  } catch (error) {
    if (error instanceof DrawIntegrityError) {
      await pauseForIntegrity(raffleId, now, error.message);
      return 'none';
    }
    // Otro proceso lo sorteó entre la comprobación y la ejecución
    const current = await prisma.raffles.findUnique({ where: { id: raffleId }, select: { status: true } });
    if (current && current.status !== 'closed') return 'none';
    throw error;
  }
}

async function pauseForIntegrity(raffleId: string, now: Date, reason: string) {
  await prisma.$transaction(async (tx) => {
    const paused = await tx.raffles.updateMany({
      where: { id: raffleId, automation_paused_at: null },
      data: { automation_paused_at: now, pause_reason: reason },
    });
    if (paused.count === 0) return;
    await notifyTeam(tx, 'raffles.manage', {
      title: 'Sorteo detenido por seguridad',
      message: reason,
      actionUrl: `/administrador/sorteos/${raffleId}`,
      dedupeKey: `raffle-integrity:${raffleId}`,
    });
    await recordAudit({ actorRole: SYSTEM_ACTOR.role, action: 'raffle.pause', entityType: 'raffle', entityId: raffleId, data: { reason } }, tx);
  });
}

/** Avanza todos los sorteos que tengan algo pendiente. El error de uno no detiene a los demás. */
export async function advanceAllRaffles(now: Date): Promise<void> {
  const due = await prisma.raffles.findMany({
    where: {
      automation_paused_at: null,
      OR: [
        { status: 'closed', draw_date: { lte: now } },
        { status: 'active', end_date: { lte: now } },
        { status: { in: ['verifying', 'drawn'] } },
      ],
    },
    // "closed" va antes alfabéticamente que "drawn" y "verifying"; los sorteos a su hora se atienden primero
    orderBy: [{ draw_date: 'asc' }],
    select: { id: true, title: true, status: true },
  });
  due.sort((a, b) => Number(b.status === 'closed') - Number(a.status === 'closed'));

  const failures: string[] = [];
  for (const raffle of due) {
    try {
      for (let step = 0; step < 5; step += 1) {
        const outcome = await advanceRaffle(raffle.id, now);
        if (outcome === 'none' || outcome === 'waiting_review') break;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`${raffle.id}: ${message}`);
      await prisma.$transaction((tx) =>
        notifyTeam(tx, 'raffles.manage', {
          title: 'Un sorteo no pudo avanzar',
          message: `"${raffle.title}": ${message} El sistema lo seguirá intentando.`,
          actionUrl: `/administrador/sorteos/${raffle.id}`,
          dedupeKey: `raffle-error:${raffle.id}:${now.toISOString().slice(0, 10)}`,
        }),
      );
    }
  }
  if (failures.length > 0) throw new Error(failures.join(' | '));
}
