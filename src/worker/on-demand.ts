import { after } from 'next/server';
import { prisma } from '../lib/db';
import { deliverOutbox } from '../lib/mail-outbox';
import { runTick } from './tick';

/**
 * En Vercel no puede haber un programa siempre encendido (`npm run worker`). En su lugar, el mismo ciclo corre cada
 * 30 minutos (`vercel.json`) y con las visitas. `WORKER_MODE` (`process` o `visits`) lo fija a mano.
 */
export function runsOnVisits(): boolean {
  const chosen = process.env.WORKER_MODE;
  if (chosen === 'visits' || chosen === 'process') return chosen === 'visits';
  return Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
}

const MINUTE = 60_000;
/** Tandas de correo por ciclo: lo demás sale en el siguiente */
const MAIL_ROUNDS = 5;

let lastLook = 0;

/**
 * Corre un ciclo si el último empezó hace más de `gapMs`. Es seguro llamarlo a la vez desde muchas visitas:
 * dentro de un mismo servidor se frena aquí y entre servidores, con el bloqueo de `runTick`.
 */
export async function runIfDue(now: Date, gapMs = MINUTE): Promise<boolean> {
  if (!runsOnVisits() || now.getTime() - lastLook < gapMs) return false;
  lastLook = now.getTime();
  const last = await prisma.worker_status.findUnique({ where: { id: 'main' }, select: { heartbeat_at: true } });
  if (last && now.getTime() - last.heartbeat_at.getTime() < gapMs) return false;

  const { ran } = await runTick(now);
  if (!ran) return false;
  for (let round = 0; round < MAIL_ROUNDS; round += 1) {
    const { sent, failed } = await deliverOutbox(new Date());
    if (sent + failed === 0) break;
  }
  return true;
}

/** Revisa lo pendiente después de responder: la visita ya recibió su página, así que un fallo solo se anota */
export function checkAfterVisit(gapMs?: number): void {
  if (!runsOnVisits()) return;
  after(async () => {
    try {
      await runIfDue(new Date(), gapMs);
    } catch (error) {
      console.error('[worker] con una visita:', error);
    }
  });
}

/** Solo para pruebas */
export function forgetLastLook(): void {
  lastLook = 0;
}
