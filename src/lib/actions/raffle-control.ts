'use server';

import { revalidatePath } from 'next/cache';
import type { raffles } from '@prisma/client';
import { recordAudit } from '../audit';
import { AuthorizationError, requirePermission, type User } from '../auth/get-user';
import { prisma } from '../db';
import { formatDateTime } from '../format';
import { notify, notifyMany } from '../notify';
import { CancelError, cancelRaffle, raffleAudience } from '../raffle/cancel';
import { conditionChanges, conditionsNotice, datesToRenew } from '../raffle/conditions';
import { MIN_COMMITMENT_MS } from '../raffle/lifecycle';
import { AWAITING_STATUSES } from '../raffle/winners';
import { getRaffleSettings } from '../settings';

type ActionResult = { success: boolean; error?: string };
export type ResumeDates = { end_date?: string | null; draw_date?: string | null };

class ControlError extends Error {}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Estados en los que el proceso automático todavía tiene algo que hacer */
const RUNNING_STATUSES = ['active', 'verifying', 'closed', 'drawn'];

function reasonOf(value: unknown): string {
  const reason = String(value ?? '').trim();
  if (reason.length < 10 || reason.length > 300) throw new ControlError('Escribe el motivo (entre 10 y 300 caracteres).');
  return reason;
}

async function control(raffleId: string, fn: (admin: User, id: string) => Promise<void>): Promise<ActionResult> {
  try {
    const admin = await requirePermission('raffles.manage');
    const id = String(raffleId ?? '');
    if (!UUID_PATTERN.test(id)) throw new ControlError('Sorteo no encontrado.');
    await fn(admin, id);
    revalidatePath('/', 'layout');
    return { success: true };
  } catch (error) {
    if (error instanceof ControlError || error instanceof CancelError || error instanceof AuthorizationError) return { success: false, error: error.message };
    console.error('[raffle-control]', error);
    return { success: false, error: 'No se pudo completar la operación. Intenta nuevamente.' };
  }
}

/** Cancela un sorteo y crea las devoluciones. Pide escribir el título porque no se puede deshacer. */
export async function cancelRaffleAction(raffleId: string, input: { reason: string; confirmTitle: string }): Promise<ActionResult> {
  return control(raffleId, async (admin, id) => {
    const reason = reasonOf(input?.reason);
    const raffle = await prisma.raffles.findUnique({ where: { id }, select: { title: true } });
    if (!raffle) throw new ControlError('Sorteo no encontrado.');
    if (String(input?.confirmTitle ?? '').trim() !== raffle.title.trim()) throw new ControlError('Escribe el título exacto del sorteo para confirmar.');
    await prisma.$transaction((tx) => cancelRaffle(tx, { raffleId: id, reason, actor: admin, now: new Date() }), { timeout: 60_000 });
  });
}

/** Freno de emergencia: el sistema no vende, cierra ni sortea hasta que se reanude */
export async function pauseRaffle(raffleId: string, reason: string): Promise<ActionResult> {
  return control(raffleId, async (admin, id) => {
    const cleanReason = reasonOf(reason);
    await prisma.$transaction(async (tx) => {
      const paused = await tx.raffles.updateMany({
        where: { id, status: { in: RUNNING_STATUSES }, automation_paused_at: null },
        data: { automation_paused_at: new Date(), pause_reason: cleanReason },
      });
      if (paused.count === 0) throw new ControlError('Este sorteo no se puede pausar o ya está en pausa.');
      await recordAudit({ actorId: admin.id, actorRole: admin.role, action: 'raffle.pause', entityType: 'raffle', entityId: id, data: { reason: cleanReason } }, tx);
    });
  });
}

/** Fechas nuevas para lo que venció durante la pausa. Solo se pueden postergar y deben dejar tiempo para revisar pagos. */
function renewedDates(raffle: raffles, input: ResumeDates, defaultReviewHours: number, now: Date): { end_date?: Date; draw_date?: Date } {
  const needed = datesToRenew(raffle, now);
  if (needed.length === 0) return {};
  const read = (value: unknown) => {
    const date = typeof value === 'string' && value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) throw new ControlError('Las fechas del sorteo pasaron durante la pausa: elige las nuevas.');
    return date;
  };
  const drawDate = read(input?.draw_date);
  const from = needed.includes('end_date') ? read(input?.end_date) : now;
  if (needed.includes('end_date') && from <= now) throw new ControlError('El cierre de la venta debe ser una fecha futura.');
  const gap = needed.includes('end_date') ? (raffle.review_hours ?? defaultReviewHours) * 3_600_000 + MIN_COMMITMENT_MS : MIN_COMMITMENT_MS;
  if (drawDate.getTime() - from.getTime() < gap) {
    const hours = gap / 3_600_000;
    throw new ControlError(needed.includes('end_date') ? `Deja al menos ${hours} horas entre el cierre y el sorteo para revisar los últimos pagos.` : `El sorteo debe ser al menos ${hours} ${hours === 1 ? 'hora' : 'horas'} después de ahora.`);
  }
  if (raffle.draw_date && drawDate < raffle.draw_date) throw new ControlError('La fecha del sorteo solo puede postergarse.');
  return { draw_date: drawDate, ...(needed.includes('end_date') ? { end_date: from } : {}) };
}

export async function resumeRaffle(raffleId: string, dates: ResumeDates = {}): Promise<ActionResult> {
  return control(raffleId, async (admin, id) => {
    const settings = await getRaffleSettings();
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM raffles WHERE id = ${id}::uuid FOR UPDATE`;
      const raffle = await tx.raffles.findUnique({ where: { id } });
      if (!raffle?.automation_paused_at) throw new ControlError('Este sorteo no está en pausa.');
      const renewed = renewedDates(raffle, dates, settings.reviewHours, new Date());
      const updated = await tx.raffles.update({ where: { id }, data: { automation_paused_at: null, pause_reason: null, ...renewed } });
      const changes = conditionChanges(raffle, updated);
      if (changes.length > 0) {
        await tx.raffle_favorites.updateMany({ where: { raffle_id: id }, data: { reminded_at: null } });
        await notifyMany(tx, await raffleAudience(tx, id), {
          title: 'El sorteo continúa con fecha nueva',
          message: `"${raffle.title}" estuvo en pausa y ya continúa. ${conditionsNotice(changes)} Tus boletos siguen valiendo.`,
          actionUrl: `/sorteos/${id}`,
          email: 'raffles',
          dedupeKey: `raffle-resumed:${id}:${updated.updated_at.toISOString()}`,
          expiresAt: updated.draw_date,
        });
      }

      // El tiempo en pausa no se le descuenta a los ganadores
      const pausedMs = Date.now() - raffle.automation_paused_at.getTime();
      const waiting = await tx.winners.findMany({
        where: { raffle_id: id, status: { in: AWAITING_STATUSES }, claim_deadline: { gt: raffle.automation_paused_at } },
        select: { id: true, user_id: true, claim_deadline: true },
      });
      for (const winner of waiting) {
        const deadline = new Date(winner.claim_deadline!.getTime() + pausedMs);
        await tx.winners.update({ where: { id: winner.id }, data: { claim_deadline: deadline, final_notice_at: null } });
        await notify(tx, {
          userId: winner.user_id,
          title: 'Tienes más tiempo para aceptar tu premio',
          message: `El sorteo "${raffle.title}" estuvo en pausa y ya continúa. Ahora tienes hasta el ${formatDateTime(deadline)} para aceptar tu premio.`,
          type: 'prize',
          actionUrl: '/app',
          email: 'essential',
          expiresAt: deadline,
          dedupeKey: `prize-extended:${winner.id}:${deadline.toISOString()}`,
        });
      }
      await recordAudit({ actorId: admin.id, actorRole: admin.role, action: 'raffle.resume', entityType: 'raffle', entityId: id, data: renewed }, tx);
    });
  });
}
