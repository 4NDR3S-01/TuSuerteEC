'use server';

import { prisma } from '../db';
import { getCurrentUser } from '../auth/get-user';
import { can } from '../auth/roles';
import { getOutboxStatus } from '../mail-outbox';

/** Sin latido durante este tiempo, el proceso automático se considera detenido */
const WORKER_STALE_MS = 3 * 60_000;

export type OpsAlert = { id: string; title: string; description: string; href: string; tone: 'warning' | 'info' | 'danger' };

/**
 * Alertas operativas reales (calculadas desde la base de datos) para el panel del staff y del admin.
 * Cada alerta solo se muestra a quien tiene permiso para resolverla.
 */
export async function getOpsAlerts(basePath: '/administrador' | '/staff'): Promise<OpsAlert[]> {
  const user = await getCurrentUser();
  if (!user || !can(user.role, 'staff_panel.access')) return [];

  const now = new Date();
  const canConfigure = can(user.role, 'settings.manage');
  const [pendingPayments, pendingWinners, toClose, toDraw, worker, outbox] = await Promise.all([
    can(user.role, 'payments.review') ? prisma.payment_transactions.count({ where: { status: 'pending' } }) : 0,
    can(user.role, 'winners.manage') ? prisma.winners.count({ where: { status: 'pending_contact' } }) : 0,
    can(user.role, 'raffles.manage') ? prisma.raffles.count({ where: { status: 'active', end_date: { lte: now } } }) : 0,
    can(user.role, 'raffles.draw') ? prisma.raffles.count({ where: { status: 'closed', draw_date: { lte: now } } }) : 0,
    prisma.worker_status.findUnique({ where: { id: 'main' } }),
    canConfigure ? getOutboxStatus() : null,
  ]);

  const paymentsHref = basePath === '/administrador' ? '/administrador/pagos/transacciones' : '/staff/pagos';
  const alerts: OpsAlert[] = [];
  if (!worker || now.getTime() - worker.heartbeat_at.getTime() > WORKER_STALE_MS) {
    alerts.push({
      id: 'worker',
      title: 'El proceso automático está detenido',
      description: 'Los sorteos no avanzan ni salen correos hasta que se inicie en el servidor (npm run worker).',
      href: canConfigure ? '/administrador/configuracion' : basePath,
      tone: 'danger',
    });
  }
  if (outbox?.failed) alerts.push({ id: 'mail-failed', title: 'Correos sin entregar', description: `${outbox.failed} correo(s) fallaron tras varios intentos.`, href: '/administrador/configuracion', tone: 'danger' });
  if (outbox && !outbox.configured) alerts.push({ id: 'mail-config', title: 'Falta configurar el correo', description: `${outbox.pending} correo(s) en espera. Los avisos solo se ven dentro de la app.`, href: '/administrador/configuracion', tone: 'warning' });
  if (pendingPayments) alerts.push({ id: 'payments', title: 'Pagos por revisar', description: `${pendingPayments} comprobante(s) esperan verificación.`, href: paymentsHref, tone: 'warning' });
  if (pendingWinners) alerts.push({ id: 'winners', title: 'Ganadores sin contactar', description: `${pendingWinners} ganador(es) pendientes de contacto.`, href: `${basePath}/ganadores`, tone: 'info' });
  if (toClose) alerts.push({ id: 'close', title: 'Sorteos por cerrar', description: `${toClose} sorteo(s) pasaron su fecha de cierre y siguen abiertos.`, href: '/administrador/sorteos', tone: 'danger' });
  if (toDraw) alerts.push({ id: 'draw', title: 'Sorteos por ejecutar', description: `${toDraw} sorteo(s) cerrados llegaron a su fecha de sorteo.`, href: '/administrador/sorteos', tone: 'warning' });
  return alerts;
}
