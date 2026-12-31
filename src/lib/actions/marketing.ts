'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '../db';
import { getCurrentUser } from '../auth/get-user';
import { checkRateLimit } from '../security/rate-limit';

type ActionResult = { success: boolean; error?: string; favorite?: boolean };

/** Agrega o quita un sorteo de los favoritos del usuario */
export async function toggleFavoriteRaffle(raffleId: string): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Inicia sesión para guardar sorteos.' };
  if (!checkRateLimit(`favorite:${user.id}`, { limit: 60, windowMs: 60 * 1000 }).allowed) {
    return { success: false, error: 'Demasiadas acciones seguidas. Espera un momento.' };
  }

  const raffle = await prisma.raffles.findUnique({ where: { id: String(raffleId ?? '') }, select: { id: true, status: true } });
  if (!raffle || raffle.status === 'draft') return { success: false, error: 'Sorteo no encontrado.' };

  const key = { user_id_raffle_id: { user_id: user.id, raffle_id: raffle.id } };
  const existing = await prisma.raffle_favorites.findUnique({ where: key });

  if (existing) {
    await prisma.raffle_favorites.delete({ where: key });
  } else {
    await prisma.raffle_favorites.create({ data: { user_id: user.id, raffle_id: raffle.id } }).catch(() => undefined);
  }

  revalidatePath('/app', 'layout');
  revalidatePath(`/app/sorteos/${raffle.id}`);
  return { success: true, favorite: !existing };
}

