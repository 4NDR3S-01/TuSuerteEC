import { prisma } from '../db';
import { formatDateTime } from '../format';
import { forEachIsolated } from '../isolate';
import { notifyMany } from '../notify';

const REMINDER_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Avisa a quienes guardaron un sorteo que cierra en las próximas 24 horas, una vez por fecha de cierre */
export async function processFavoriteReminders(now: Date): Promise<void> {
  const closing = await prisma.raffles.findMany({
    where: { status: 'active', automation_paused_at: null, end_date: { gt: now, lte: new Date(now.getTime() + REMINDER_WINDOW_MS) } },
    select: { id: true, title: true, end_date: true },
  });

  await forEachIsolated(closing, async (raffle) => {
    const windowStart = new Date(raffle.end_date!.getTime() - REMINDER_WINDOW_MS);
    await prisma.$transaction(async (tx) => {
      const due = await tx.raffle_favorites.updateManyAndReturn({
        where: {
          raffle_id: raffle.id,
          OR: [{ reminded_at: null }, { reminded_at: { lt: windowStart } }],
          profiles: { user: { suspended_at: null } },
        },
        data: { reminded_at: now },
        select: { user_id: true },
      });
      await notifyMany(tx, due.map((row) => row.user_id), {
        title: 'Un sorteo que guardaste está por cerrar',
        message: `"${raffle.title}" cierra el ${formatDateTime(raffle.end_date)}.`,
        actionUrl: `/app/sorteos/${raffle.id}`,
        email: 'raffles',
        expiresAt: raffle.end_date!,
        dedupeKey: `favorite-closing:${raffle.id}:${raffle.end_date!.toISOString()}`,
      });
    });
  });
}
