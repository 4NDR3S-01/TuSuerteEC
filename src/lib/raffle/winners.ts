import { Prisma } from '@prisma/client';
import { recordAudit, SYSTEM_ACTOR, type Actor } from '../audit';
import { prisma } from '../db';
import { formatDateTime } from '../format';
import { notify, notifyTeam } from '../notify';
import { getRaffleSettings } from '../settings';
import { LEGACY_DRAW_ALGORITHM, computeEntriesHash, isVerifiable, selectSubstitute, selectWinningTickets } from './draw-algorithm';
import { DrawIntegrityError, eligibleEntriesWhere } from './raffle-algorithm';

type Tx = Prisma.TransactionClient;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Antelación mínima del último aviso; admite el retraso normal entre ciclos */
const MIN_FINAL_NOTICE_MS = 23 * HOUR_MS;

/** Error con mensaje apto para mostrar */
export class PrizeError extends Error {}

export type ForfeitReason = 'no_response' | 'declined' | 'disqualified';

/** Todavía no acepta: el plazo corre */
export const AWAITING_STATUSES = ['pending_contact', 'contacted'];

const FORFEIT_NOTICE: Record<ForfeitReason, (raffle: string) => string> = {
  no_response: (raffle) => `Terminó el plazo para aceptar tu premio de "${raffle}" y el puesto pasó a un suplente.`,
  declined: (raffle) => `Registramos tu renuncia al premio de "${raffle}".`,
  disqualified: (raffle) => `Tu premio de "${raffle}" quedó sin efecto tras la revisión del equipo. Si no estás de acuerdo, contáctanos.`,
};

/** Bloquea el sorteo y después lee al ganador: todas las operaciones de premios siguen este orden */
async function lockWinner(tx: Tx, winnerId: string) {
  const found = await tx.winners.findUnique({ where: { id: winnerId }, select: { raffle_id: true } });
  if (!found) throw new PrizeError('Premio no encontrado.');
  await tx.$queryRaw`SELECT id FROM raffles WHERE id = ${found.raffle_id}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM winners WHERE id = ${winnerId}::uuid FOR UPDATE`;
  return tx.winners.findUniqueOrThrow({ where: { id: winnerId }, include: { raffles: true } });
}

/** Registra que la persona ganadora acepta el premio; el plazo deja de correr */
export async function acceptPrize(
  winnerId: string,
  { userId, actor, note, now }: { userId?: string; actor: Actor; note?: string; now: Date },
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const winner = await lockWinner(tx, winnerId);
    if (userId && winner.user_id !== userId) throw new PrizeError('Premio no encontrado.');
    if (winner.status === 'accepted' || winner.status === 'prize_delivered') throw new PrizeError('Este premio ya fue aceptado.');
    if (!AWAITING_STATUSES.includes(winner.status)) throw new PrizeError('Este premio ya no está disponible: pasó a un suplente.');
    // En pausa el plazo no corre
    if (winner.claim_deadline && now > winner.claim_deadline && !winner.raffles.automation_paused_at) {
      throw new PrizeError('El plazo para aceptar este premio ya terminó.');
    }

    await tx.winners.update({ where: { id: winnerId }, data: { status: 'accepted', accepted_at: now, ...(note ? { notes: note } : {}) } });
    await notify(tx, {
      userId: winner.user_id,
      title: 'Premio aceptado',
      message: `Registramos que aceptas el premio de "${winner.raffles.title}". Te contactaremos para coordinar la entrega. Nunca te pediremos dinero para entregarlo.`,
      type: 'success',
      actionUrl: '/app',
      email: 'essential',
      dedupeKey: `prize-accepted:${winnerId}`,
    });
    await notifyTeam(tx, 'winners.manage', {
      title: 'Premio por entregar',
      message: `El premio del ${winner.prize_position}° lugar de "${winner.raffles.title}" fue aceptado. Coordina la entrega.`,
      actionUrl: '/staff/ganadores',
      email: 'none',
      dedupeKey: `prize-to-deliver:${winnerId}`,
    });
    await recordAudit({ actorId: actor.id, actorRole: actor.role, action: 'winner.accept', entityType: 'winner', entityId: winnerId, data: note ? { note } : null }, tx);
  });
}

type DrawnRaffle = { id: string; draw_seed: string | null; draw_algorithm: string | null; entries_hash: string | null };

/**
 * Siguiente boleto según el mismo cálculo del sorteo; `null` si no queda ninguno. Quien perdió el puesto
 * queda excluido de él con todos sus boletos, salvo en los sorteos publicados con las reglas anteriores.
 */
async function findSubstitute(tx: Tx, raffle: DrawnRaffle, position: number | null) {
  // Los sorteos sin semilla publicada no tienen con qué calcular suplentes
  if (!raffle.draw_seed || !isVerifiable(raffle.draw_algorithm)) return null;

  const entries = await tx.raffle_entries.findMany({
    where: eligibleEntriesWhere(raffle.id),
    select: { id: true, user_id: true, ticket_number: true },
  });
  const tickets = entries.map((entry) => entry.ticket_number);
  if ((await computeEntriesHash(tickets)) !== raffle.entries_hash) {
    throw new DrawIntegrityError('Las participaciones cambiaron después del cierre. No se puede elegir un suplente sin revisión.');
  }

  const taken = await tx.winners.findMany({
    where: { raffle_id: raffle.id },
    select: { user_id: true, prize_position: true, status: true, draw_order: true, raffle_entries: { select: { ticket_number: true } } },
  });
  if (raffle.draw_algorithm === LEGACY_DRAW_ALGORITHM) {
    const used = Math.max(0, ...taken.map((winner) => winner.draw_order ?? 0));
    if (used >= tickets.length) return null;
    const order = await selectWinningTickets(tickets, used + 1, raffle.draw_seed);
    return { entry: entries.find((entry) => entry.ticket_number === order[used])!, drawOrder: used + 1, skipped: [] };
  }

  const losers = new Set(taken.filter((winner) => winner.prize_position === position && winner.status === 'forfeited').map((winner) => winner.user_id));
  const found = await selectSubstitute({
    ticketNumbers: tickets,
    seed: raffle.draw_seed,
    used: new Set(taken.flatMap((winner) => winner.raffle_entries?.ticket_number ?? [])),
    excluded: new Set(entries.filter((entry) => losers.has(entry.user_id)).map((entry) => entry.ticket_number)),
  });
  return found && { entry: entries.find((entry) => entry.ticket_number === found.ticket)!, drawOrder: found.drawOrder, skipped: found.skipped };
}

/** El ganador pierde el puesto y pasa al suplente que corresponda, con un plazo nuevo */
export async function forfeitPrize(
  winnerId: string,
  { reason, detail, userId, actor, now }: { reason: ForfeitReason; detail?: string; userId?: string; actor: Actor; now: Date },
): Promise<{ replacementId: string | null }> {
  return prisma.$transaction(
    async (tx) => {
      const winner = await lockWinner(tx, winnerId);
      const raffle = winner.raffles;
      if (userId && winner.user_id !== userId) throw new PrizeError('Premio no encontrado.');
      if (!AWAITING_STATUSES.includes(winner.status) && !(winner.status === 'accepted' && reason !== 'no_response')) {
        throw new PrizeError(winner.status === 'prize_delivered' ? 'Este premio ya fue entregado.' : 'Este premio ya cambió de estado.');
      }
      if (reason === 'no_response' && (!winner.claim_deadline || winner.claim_deadline > now || raffle.automation_paused_at)) {
        throw new PrizeError('El plazo para aceptar todavía no termina.');
      }

      await tx.winners.update({ where: { id: winnerId }, data: { status: 'forfeited', forfeited_at: now, forfeit_reason: reason, forfeit_detail: detail ?? null } });
      if (winner.entry_id) await tx.raffle_entries.update({ where: { id: winner.entry_id }, data: { is_winner: false } });
      await notify(tx, {
        userId: winner.user_id,
        title: reason === 'declined' ? 'Renunciaste al premio' : 'Perdiste el premio',
        message: FORFEIT_NOTICE[reason](raffle.title),
        type: 'warning',
        actionUrl: `/resultados/${raffle.id}`,
        email: 'essential',
        dedupeKey: `prize-lost:${winnerId}`,
      });

      const substitute = await findSubstitute(tx, raffle, winner.prize_position);
      let replacementId: string | null = null;
      if (substitute) {
        const claimDays = raffle.claim_days ?? (await getRaffleSettings()).claimDays;
        const deadline = new Date(now.getTime() + claimDays * DAY_MS);
        const replacement = await tx.winners.create({
          data: {
            raffle_id: raffle.id,
            entry_id: substitute.entry.id,
            user_id: substitute.entry.user_id,
            prize_position: winner.prize_position,
            draw_order: substitute.drawOrder,
            skipped_tickets: substitute.skipped,
            replaces_id: winnerId,
            claim_deadline: deadline,
            status: 'pending_contact',
          },
        });
        replacementId = replacement.id;
        await tx.raffle_entries.update({ where: { id: substitute.entry.id }, data: { is_winner: true } });
        await notify(tx, {
          userId: substitute.entry.user_id,
          title: '¡Ganaste un sorteo!',
          message: `Tu boleto ${substitute.entry.ticket_number} es el siguiente en el sorteo "${raffle.title}" y ahora tienes el ${winner.prize_position}° lugar. Acepta tu premio antes del ${formatDateTime(deadline)}; si no respondes, pasará a otro suplente.`,
          type: 'prize',
          actionUrl: '/app',
          email: 'essential',
          dedupeKey: `prize-won:${substitute.entry.id}`,
          expiresAt: deadline,
        });
      } else {
        await notifyTeam(tx, 'raffles.manage', {
          title: 'Premio desierto',
          message: `El ${winner.prize_position}° lugar de "${raffle.title}" quedó sin ganador: no quedan boletos de otra persona.`,
          actionUrl: '/administrador/personas/ganadores',
          dedupeKey: `prize-void:${winnerId}`,
        });
      }

      await recordAudit(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'winner.forfeit',
          entityType: 'winner',
          entityId: winnerId,
          data: { reason, detail: detail ?? null, replacement_id: replacementId, draw_order: substitute?.drawOrder ?? null, ticket: substitute?.entry.ticket_number ?? null, skipped_tickets: substitute?.skipped ?? [] },
        },
        tx,
      );
      return { replacementId };
    },
    { timeout: 60_000 },
  );
}

type Waiting = {
  id: string; user_id: string; entry_id: string | null; status: string; claim_deadline: Date | null; final_notice_at: Date | null;
  raffles: { id: string; title: string; claim_days: number | null };
};

/** El equipo habló con el ganador, o al menos un aviso le llegó por correo o lo abrió en la app */
async function wasReached(winner: Waiting): Promise<boolean> {
  if (winner.status === 'contacted') return true;
  const won = `prize-won:${winner.entry_id}`;
  const reminder = `prize-reminder:${winner.id}:`;
  const [mails, read] = await Promise.all([
    prisma.email_outbox.count({
      where: { user_id: winner.user_id, status: 'sent', OR: [{ dedupe_key: `${won}:${winner.user_id}` }, { dedupe_key: { startsWith: reminder } }] },
    }),
    prisma.notifications.count({
      where: { user_id: winner.user_id, read: true, OR: [{ dedupe_key: won }, { dedupe_key: { startsWith: reminder } }] },
    }),
  ]);
  return mails + read > 0;
}

/** Último aviso. Con el plazo ya vencido lo amplía 24 horas para que el ganador alcance a responder. */
async function sendFinalNotice(winner: Waiting, now: Date): Promise<void> {
  const current = winner.claim_deadline!;
  const deadline = current > now ? current : new Date(now.getTime() + DAY_MS);
  await prisma.$transaction(async (tx) => {
    // Condicionado: si aceptó o el plazo cambió mientras tanto, no se toca
    const updated = await tx.winners.updateMany({
      where: { id: winner.id, status: { in: AWAITING_STATUSES }, claim_deadline: current },
      data: { claim_deadline: deadline, final_notice_at: now },
    });
    if (updated.count === 0) return;
    await notify(tx, { ...reminderOf(winner, deadline), title: 'Último día para aceptar tu premio', dedupeKey: `prize-reminder:${winner.id}:last:${deadline.toISOString()}` });
  });
}

async function alertUnreached(winner: Waiting): Promise<void> {
  await prisma.$transaction((tx) =>
    notifyTeam(tx, 'winners.manage', {
      title: 'Contacta a un ganador',
      message: `Ningún aviso le ha llegado a un ganador de "${winner.raffles.title}". Llámalo y registra el contacto; mientras tanto ampliamos su plazo cada día.`,
      actionUrl: '/staff/ganadores',
      dedupeKey: `prize-unreached:${winner.id}`,
    }),
  );
}

function reminderOf(winner: Waiting, deadline: Date) {
  return {
    userId: winner.user_id,
    message: `Tienes hasta el ${formatDateTime(deadline)} para aceptar tu premio de "${winner.raffles.title}". Si no respondes, pasará a un suplente.`,
    type: 'prize' as const,
    actionUrl: '/app',
    email: 'essential' as const,
    expiresAt: deadline,
  };
}

/**
 * Recuerda los plazos y pasa al suplente los premios sin respuesta. Nadie pierde el puesto sin un
 * último aviso con 24 horas y sin constancia de que algún aviso le llegó: mientras falte, el plazo
 * se amplía. Un error no detiene a los demás.
 */
export async function processPrizeDeadlines(now: Date): Promise<void> {
  const waiting = await prisma.winners.findMany({
    where: { status: { in: AWAITING_STATUSES }, claim_deadline: { not: null }, raffles: { status: 'drawn', automation_paused_at: null } },
    orderBy: { claim_deadline: 'asc' },
    select: { id: true, user_id: true, entry_id: true, status: true, claim_deadline: true, final_notice_at: true, raffles: { select: { id: true, title: true, claim_days: true } } },
  });
  if (waiting.length === 0) return;
  const settings = await getRaffleSettings();

  const failures: string[] = [];
  for (const winner of waiting) {
    const deadline = winner.claim_deadline!;
    const left = deadline.getTime() - now.getTime();
    try {
      if (left <= 0) {
        const warned = winner.final_notice_at !== null && now.getTime() - winner.final_notice_at.getTime() >= MIN_FINAL_NOTICE_MS;
        if (warned && (await wasReached(winner))) {
          await forfeitPrize(winner.id, { reason: 'no_response', actor: SYSTEM_ACTOR, now });
          continue;
        }
        await sendFinalNotice(winner, now);
        if (warned) await alertUnreached(winner);
        continue;
      }
      if (left <= DAY_MS) {
        if (!winner.final_notice_at) await sendFinalNotice(winner, now);
        continue;
      }
      const claimMs = (winner.raffles.claim_days ?? settings.claimDays) * DAY_MS;
      if (left > claimMs / 2) continue;
      await prisma.$transaction((tx) =>
        notify(tx, { ...reminderOf(winner, deadline), title: 'Recuerda aceptar tu premio', dedupeKey: `prize-reminder:${winner.id}:half` }),
      );
    } catch (error) {
      // Aceptó o cambió mientras tanto: no es un fallo
      if (error instanceof PrizeError) continue;
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`${winner.raffles.id}: ${message}`);
      await prisma.$transaction((tx) =>
        notifyTeam(tx, 'raffles.manage', {
          title: 'No se pudo asignar un suplente',
          message: `"${winner.raffles.title}": ${message}`,
          actionUrl: '/administrador/personas/ganadores',
          dedupeKey: `prize-error:${winner.id}`,
        }),
      );
    }
  }
  if (failures.length > 0) throw new Error(failures.join(' | '));
}
