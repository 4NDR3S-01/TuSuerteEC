/**
 * Proceso automático de TuSuerte (`npm run worker`). Debe estar siempre encendido, junto al servidor web.
 * Dos bucles independientes: los sorteos y el correo, para que un servidor de correo lento no retrase un sorteo.
 */
import { loadEnvConfig } from '@next/env';

async function main() {
  loadEnvConfig(process.cwd());
  // Se importan después de cargar las variables de entorno
  const { prisma } = await import('../lib/db');
  const { deliverOutbox } = await import('../lib/mail-outbox');
  const { runTick, millisecondsUntilNextTick } = await import('./tick');

  let stopping = false;
  const wakeUps = new Set<() => void>();
  const stop = () => {
    stopping = true;
    wakeUps.forEach((wake) => wake());
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        wakeUps.delete(finish);
        resolve();
      };
      const timer = setTimeout(finish, ms);
      wakeUps.add(finish);
    });

  const loop = async (name: string, step: () => Promise<number>) => {
    while (!stopping) {
      let delay = 10_000;
      try {
        delay = await step();
      } catch (error) {
        // Por ejemplo, la base de datos no responde: se reintenta sin terminar el proceso
        console.error(`[worker] ${name}:`, error);
      }
      if (!stopping) await sleep(delay);
    }
  };

  console.info('[worker] iniciado');
  await Promise.all([
    loop('sorteos', async () => {
      const now = new Date();
      await runTick(now);
      const next = await prisma.raffles.findFirst({
        where: { status: 'closed', automation_paused_at: null, draw_date: { gt: now } },
        orderBy: { draw_date: 'asc' },
        select: { draw_date: true },
      });
      return millisecondsUntilNextTick(new Date(), next?.draw_date ?? null);
    }),
    loop('correo', async () => {
      const { sent, failed } = await deliverOutbox(new Date());
      return sent + failed > 0 ? 1_000 : 15_000;
    }),
  ]);
  await prisma.$disconnect();
  console.info('[worker] detenido');
}

main().catch((error) => {
  console.error('[worker] no pudo iniciar', error);
  process.exit(1);
});
