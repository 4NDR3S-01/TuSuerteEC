import 'server-only';

import { prisma } from './db';
import { mailConfigured, sendMail } from './mail';
import { notifyTeam } from './notify';
import { pageRange, type Page } from './queries/page';

const MINUTE = 60_000;
/** Espera antes de cada reintento; tras el último, el correo queda como fallido */
const RETRY_MINUTES = [1, 5, 30, 120];
/** Mientras se envía, la fila queda apartada este tiempo para que otro proceso no la tome */
const CLAIM_MINUTES = 5;
const BATCH = 20;

/** Descarta los correos vencidos y envía los pendientes. Sin SMTP configurado los deja en espera. */
export async function deliverOutbox(now: Date, send: typeof sendMail = sendMail): Promise<{ sent: number; failed: number }> {
  const result = { sent: 0, failed: 0 };
  // También sin SMTP: al configurarlo no deben salir de golpe avisos de hace semanas
  await prisma.email_outbox.updateMany({
    where: { status: 'pending', next_attempt_at: { lte: now }, expires_at: { lte: now } },
    data: { status: 'expired' },
  });
  if (!mailConfigured()) return result;

  const due = await prisma.email_outbox.findMany({
    where: { status: 'pending', next_attempt_at: { lte: now } },
    orderBy: { next_attempt_at: 'asc' },
    take: BATCH,
  });

  for (const mail of due) {
    const claimed = await prisma.email_outbox.updateMany({
      where: { id: mail.id, status: 'pending', next_attempt_at: mail.next_attempt_at },
      data: { next_attempt_at: new Date(now.getTime() + CLAIM_MINUTES * MINUTE) },
    });
    if (claimed.count === 0) continue;

    try {
      await send({ to: mail.to_email, subject: mail.subject, text: mail.body_text, html: mail.body_html });
    } catch (error) {
      result.failed += 1;
      await recordFailure(mail, now, error);
      continue;
    }
    await prisma.email_outbox.update({
      where: { id: mail.id },
      data: { status: 'sent', sent_at: new Date(), attempts: { increment: 1 }, last_error: null },
    });
    result.sent += 1;
  }

  return result;
}

async function recordFailure(mail: { id: string; attempts: number; subject: string }, now: Date, error: unknown) {
  const last_error = (error instanceof Error ? error.message : String(error)).slice(0, 500);
  const retry = RETRY_MINUTES[mail.attempts];
  const attempts = mail.attempts + 1;

  if (retry !== undefined) {
    await prisma.email_outbox.update({ where: { id: mail.id }, data: { attempts, last_error, next_attempt_at: new Date(now.getTime() + retry * MINUTE) } });
    return;
  }
  await prisma.$transaction(async (tx) => {
    await tx.email_outbox.update({ where: { id: mail.id }, data: { attempts, last_error, status: 'failed' } });
    // Un solo aviso por día: si el servidor de correo falla, fallarán muchos a la vez
    await notifyTeam(tx, 'settings.manage', {
      title: 'Hay correos que no se pudieron enviar',
      message: `Falló el envío de "${mail.subject}" después de ${attempts} intentos. Revisa la configuración de correo.`,
      actionUrl: '/administrador/ajustes/correo',
      dedupeKey: `mail-failed:${now.toISOString().slice(0, 10)}`,
      email: 'none',
    });
  });
}

export async function getOutboxStatus() {
  const [pending, failed] = await Promise.all([
    prisma.email_outbox.count({ where: { status: 'pending' } }),
    prisma.email_outbox.count({ where: { status: 'failed' } }),
  ]);
  return { configured: mailConfigured(), pending, failed };
}

export type FailedMail = { id: string; to: string; subject: string; error: string | null; at: string };

/** Correos que agotaron sus intentos, sin su contenido */
export async function listFailedMails(requested: number): Promise<Page<FailedMail>> {
  const where = { status: 'failed' };
  const total = await prisma.email_outbox.count({ where });
  const { page, pages, skip, take } = pageRange(total, requested);
  const rows = await prisma.email_outbox.findMany({ where, skip, take, orderBy: [{ created_at: 'desc' }, { id: 'asc' }], select: { id: true, to_email: true, subject: true, last_error: true, created_at: true } });
  return { rows: rows.map((row) => ({ id: row.id, to: row.to_email, subject: row.subject, error: row.last_error, at: row.created_at.toISOString() })), total, page, pages };
}
