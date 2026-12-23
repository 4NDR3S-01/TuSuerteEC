'use server';

import { prisma } from '../db';
import { getCurrentUser } from '../auth/get-user';
import { can } from '../auth/roles';
import { MANUAL_DRAW_DELAY_MS } from '../raffle/raffle-algorithm';
import { getRaffleSettings } from '../settings';
import { getOutboxStatus } from '../mail-outbox';
import { encryptionReady } from '../refunds/crypto';
import { TEAM_STAGE } from '../refunds/service';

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
  const canRefund = can(user.role, 'refunds.manage');
  const [pendingPayments, pendingWinners, toDeliver, verifying, lateDraws, paused, worker, outbox, refundsReady, refundsStuck, refundsOpen] = await Promise.all([
    can(user.role, 'payments.review') ? prisma.payment_transactions.count({ where: { status: 'pending' } }) : 0,
    can(user.role, 'winners.manage') ? prisma.winners.count({ where: { status: 'pending_contact' } }) : 0,
    can(user.role, 'winners.manage') ? prisma.winners.count({ where: { status: 'accepted' } }) : 0,
    can(user.role, 'payments.review')
      ? prisma.raffles.findMany({
          where: { status: 'verifying', automation_paused_at: null, payment_transactions: { some: { status: 'pending' } } },
          select: { end_date: true, review_hours: true },
        })
      : [],
    can(user.role, 'raffles.draw')
      ? prisma.raffles.count({ where: { status: 'closed', automation_paused_at: null, draw_date: { lte: new Date(now.getTime() - MANUAL_DRAW_DELAY_MS) } } })
      : 0,
    can(user.role, 'raffles.manage') ? prisma.raffles.count({ where: { automation_paused_at: { not: null }, status: { in: ['active', 'verifying', 'closed', 'drawn'] } } }) : 0,
    prisma.worker_status.findUnique({ where: { id: 'main' } }),
    canConfigure ? getOutboxStatus() : null,
    canRefund ? prisma.refunds.count({ where: { status: 'ready' } }) : 0,
    canRefund ? prisma.refunds.count({ where: { status: 'requested', reminders_sent: { gte: TEAM_STAGE } } }) : 0,
    canRefund ? prisma.refunds.count({ where: { status: { in: ['requested', 'ready'] } } }) : 0,
  ]);

  const { reviewHours } = verifying.length > 0 ? await getRaffleSettings() : { reviewHours: 0 };
  const lateReviews = verifying.filter((raffle) => raffle.end_date!.getTime() + (raffle.review_hours ?? reviewHours) * 3_600_000 <= now.getTime()).length;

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
  if (refundsOpen && !encryptionReady()) alerts.push({ id: 'refund-key', title: 'Falta la clave para guardar cuentas bancarias', description: 'Configura DATA_ENCRYPTION_KEY en el servidor: sin ella no se pueden gestionar devoluciones.', href: '/administrador/devoluciones', tone: 'danger' });
  if (refundsReady) alerts.push({ id: 'refunds', title: 'Devoluciones por pagar', description: `${refundsReady} devolución(es) tienen la cuenta lista para transferir.`, href: '/administrador/devoluciones', tone: 'warning' });
  if (refundsStuck) alerts.push({ id: 'refunds-stuck', title: 'Devoluciones sin datos bancarios', description: `${refundsStuck} participante(s) no responden. Contáctalos.`, href: '/administrador/devoluciones', tone: 'warning' });
  if (pendingWinners) alerts.push({ id: 'winners', title: 'Ganadores sin contactar', description: `${pendingWinners} ganador(es) pendientes de contacto.`, href: `${basePath}/ganadores`, tone: 'info' });
  if (toDeliver) alerts.push({ id: 'deliver', title: 'Premios por entregar', description: `${toDeliver} premio(s) aceptados esperan su entrega.`, href: `${basePath}/ganadores`, tone: 'info' });
  if (lateReviews) alerts.push({ id: 'review-late', title: 'Pagos fuera de plazo', description: `${lateReviews} sorteo(s) no pueden continuar hasta que se revisen sus pagos.`, href: paymentsHref, tone: 'danger' });
  if (lateDraws) alerts.push({ id: 'draw-late', title: 'Sorteo sin ejecutar', description: `${lateDraws} sorteo(s) llevan más de 10 minutos de atraso. Puedes ejecutarlos desde su pantalla.`, href: '/administrador/sorteos', tone: 'danger' });
  if (paused) alerts.push({ id: 'paused', title: 'Sorteos en pausa', description: `${paused} sorteo(s) no avanzan hasta que los reanudes.`, href: '/administrador/sorteos', tone: 'warning' });
  return alerts;
}
