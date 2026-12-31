'use server';

import { revalidatePath } from 'next/cache';
import { AuthorizationError, getAccountHolder, requirePermission } from '../auth/get-user';
import { prisma } from '../db';
import { DrawIntegrityError } from '../raffle/raffle-algorithm';
import { OWN_PRIZE } from '../raffle/contact';
import { PrizeError, acceptPrize, forfeitPrize } from '../raffle/winners';

type ActionResult = { success: boolean; error?: string };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function run(winnerId: string, fn: (id: string) => Promise<unknown>): Promise<ActionResult> {
  try {
    const id = String(winnerId ?? '');
    if (!UUID_PATTERN.test(id)) throw new PrizeError('Premio no encontrado.');
    await fn(id);
    revalidatePath('/', 'layout');
    return { success: true };
  } catch (error) {
    if (error instanceof PrizeError || error instanceof AuthorizationError || error instanceof DrawIntegrityError) return { success: false, error: error.message };
    console.error('[prizes]', error);
    return { success: false, error: 'No se pudo completar la operación. Intenta nuevamente.' };
  }
}

/** Una suspensión no quita el premio: su dueño puede responder igual */
async function requireUser() {
  const user = await getAccountHolder();
  if (!user) throw new PrizeError('Inicia sesión para continuar.');
  return user;
}

export async function acceptMyPrize(winnerId: string): Promise<ActionResult> {
  return run(winnerId, async (id) => {
    const user = await requireUser();
    await acceptPrize(id, { userId: user.id, actor: user, now: new Date() });
  });
}

export async function declineMyPrize(winnerId: string): Promise<ActionResult> {
  return run(winnerId, async (id) => {
    const user = await requireUser();
    await forfeitPrize(id, { reason: 'declined', userId: user.id, actor: user, now: new Date() });
  });
}

/** El equipo registra que la persona aceptó por otro medio; la nota dice cómo */
export async function registerAcceptance(winnerId: string, note: string): Promise<ActionResult> {
  return run(winnerId, async (id) => {
    const actor = await requirePermission('winners.manage');
    const text = String(note ?? '').trim();
    if (text.length < 5 || text.length > 1000) throw new PrizeError('Anota cómo y cuándo aceptó el premio.');
    if ((await prisma.winners.count({ where: { id, user_id: actor.id } })) > 0) throw new PrizeError(OWN_PRIZE);
    await acceptPrize(id, { actor, note: text, now: new Date() });
  });
}

/** Quita el puesto por una causa de las bases. No puede hacerlo quien participa en el mismo sorteo. */
export async function disqualifyWinner(winnerId: string, reason: string): Promise<ActionResult> {
  return run(winnerId, async (id) => {
    const admin = await requirePermission('raffles.manage');
    const detail = String(reason ?? '').trim();
    if (detail.length < 10 || detail.length > 500) throw new PrizeError('Explica la causa (entre 10 y 500 caracteres). Quedará en la auditoría.');
    const own = await prisma.raffle_entries.count({ where: { user_id: admin.id, raffles: { winners: { some: { id } } } } });
    if (own > 0) throw new PrizeError('No puedes descalificar en un sorteo en el que participas. Pide a otro administrador que lo revise.');
    await forfeitPrize(id, { reason: 'disqualified', detail, actor: admin, now: new Date() });
  });
}
