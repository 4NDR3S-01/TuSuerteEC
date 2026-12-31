import type { Prisma } from '@prisma/client';
import { prisma } from '../db';

export type FeaturedRaffle = { id: string; title: string };

/** Un borrador marcado todavía no ocupa el lugar: lo toma al publicarse */
const HOLDING = ['active', 'verifying', 'closed'];
export const holdsFeatured = (status: string) => HOLDING.includes(status);

/** Sorteos publicados que hoy son el destacado de la portada, sin contar `exceptId`. Debería haber uno como máximo. */
export async function featuredRaffles(exceptId?: string, db: Prisma.TransactionClient = prisma): Promise<FeaturedRaffle[]> {
  return db.raffles.findMany({
    where: { is_trending: true, status: { in: HOLDING }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    orderBy: [{ created_at: 'desc' }, { id: 'asc' }],
    select: { id: true, title: true },
  });
}

/** Un solo cambio de destacado a la vez. Se pide antes de bloquear el sorteo. */
export async function lockFeatured(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('raffles:featured'))`;
}
