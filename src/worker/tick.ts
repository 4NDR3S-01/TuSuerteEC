import { Prisma } from '@prisma/client';
import { prisma } from '../lib/db';
import { checkMoneyDaily } from '../lib/ops/money-check';
import { expirePurchases } from '../lib/payments/purchase';
import { advanceAllRaffles } from '../lib/raffle/lifecycle';
import { processPrizeDeadlines } from '../lib/raffle/winners';
import { processSubscriptions } from '../lib/subscriptions/lifecycle';
import { processFavoriteReminders } from '../lib/marketing/favorites';
import { deliverPendingReferralRewards } from '../lib/marketing/referrals';
import { remindMissingAccounts } from '../lib/refunds/service';

export type WorkerTask = { name: string; run: (now: Date) => Promise<void> };

/** Tareas de cada ciclo, en orden. Cada una decide qué hacer según los datos guardados. */
export const lifecycleTasks: WorkerTask[] = [
  { name: 'compras', run: (now) => expirePurchases(now) },
  { name: 'sorteos', run: advanceAllRaffles },
  { name: 'premios', run: processPrizeDeadlines },
  { name: 'devoluciones', run: remindMissingAccounts },
  { name: 'planes', run: processSubscriptions },
  { name: 'referidos', run: deliverPendingReferralRewards },
  { name: 'favoritos', run: processFavoriteReminders },
  { name: 'dinero', run: checkMoneyDaily },
];

const TICK_MS = 60_000;
const LOCK_KEY = 'tusuerte:worker';
const MAX_TICK_MS = 5 * 60_000;

/**
 * Ejecuta un ciclo. La transacción externa solo sostiene un bloqueo consultivo para que dos procesos
 * no trabajen a la vez; cada tarea abre sus propias transacciones y puede fallar sin afectar a las demás.
 */
export async function runTick(now: Date, tasks: WorkerTask[] = lifecycleTasks): Promise<{ ran: boolean; errors: Record<string, string> }> {
  return prisma.$transaction(
    async (lock) => {
      const [{ locked }] = await lock.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_try_advisory_xact_lock(hashtext(${LOCK_KEY})) AS locked`;
      if (!locked) return { ran: false, errors: {} };

      await prisma.worker_status.upsert({ where: { id: 'main' }, update: { heartbeat_at: now }, create: { id: 'main', heartbeat_at: now } });

      const started = performance.now();
      const errors: Record<string, string> = {};
      for (const task of tasks) {
        try {
          await task.run(now);
        } catch (error) {
          errors[task.name] = error instanceof Error ? error.message : String(error);
          console.error(`[worker] ${task.name}:`, error);
        }
        // Un ciclo largo sigue vivo: sin esto, los paneles lo darían por detenido
        await prisma.worker_status.update({ where: { id: 'main' }, data: { heartbeat_at: new Date(now.getTime() + performance.now() - started) } });
      }

      await prisma.worker_status.update({ where: { id: 'main' }, data: { last_errors: errors as Prisma.InputJsonValue } });
      return { ran: true, errors };
    },
    { timeout: MAX_TICK_MS, maxWait: 10_000 },
  );
}

/** Un ciclo por minuto, o justo a la hora del próximo sorteo si llega antes */
export function millisecondsUntilNextTick(now: Date, nextDraw: Date | null): number {
  if (!nextDraw) return TICK_MS;
  return Math.max(0, Math.min(TICK_MS, nextDraw.getTime() - now.getTime()));
}
