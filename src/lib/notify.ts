import 'server-only';

import { Prisma } from '@prisma/client';
import { PERMISSIONS, type Permission } from './auth/roles';
import { getBaseUrl } from './utils/get-base-url';

type Tx = Prisma.TransactionClient;

/**
 * Correo que acompaña al aviso. `essential` se envía siempre (pagos, premios, devoluciones);
 * los demás respetan las preferencias del perfil; `none` avisa solo dentro de la app.
 */
export type EmailKind = 'essential' | 'raffles' | 'winners' | 'subscription' | 'none';

export type Notice = {
  title: string;
  message: string;
  type?: 'info' | 'success' | 'warning' | 'error' | 'prize';
  actionUrl?: string;
  email: EmailKind;
  /** Identifica el evento: la misma clave no se avisa dos veces a la misma persona */
  dedupeKey: string;
  /** Momento desde el que el correo ya no sirve (por ejemplo, el fin del plazo que recuerda) */
  expiresAt?: Date;
};

const BATCH = 500;
const DAY_MS = 86_400_000;
/** Días que un correo sin vencimiento propio puede esperar en la cola */
const ESSENTIAL_MAIL_DAYS = 30;
const OTHER_MAIL_DAYS = 3;

function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderEmail(notice: Notice) {
  const link = notice.actionUrl ? `${getBaseUrl()}${notice.actionUrl}` : null;
  const text = `${notice.message}${link ? `\n\nVer en TuSuerte: ${link}` : ''}\n\nEquipo TuSuerte`;
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f6f7fb;font-family:Arial,sans-serif;color:#0b1324">
<div style="max-width:560px;margin:0 auto;padding:32px 20px">
<p style="font-weight:bold;color:#c2410c">TuSuerte</p>
<div style="background:#ffffff;border-radius:12px;padding:28px">
<h1 style="margin:0 0 12px;font-size:20px">${escapeHtml(notice.title)}</h1>
<p style="margin:0;line-height:1.6;white-space:pre-line">${escapeHtml(notice.message)}</p>
${link ? `<p style="margin:24px 0 0"><a href="${escapeHtml(link)}" style="display:inline-block;background:#f97316;color:#111827;font-weight:bold;text-decoration:none;padding:12px 20px;border-radius:10px">Ver detalles</a></p>` : ''}
</div>
<p style="font-size:12px;color:#556075;line-height:1.5">Nunca te pediremos dinero para entregar un premio.</p>
</div></body></html>`;
  return { text, html };
}

/** Avisa a varias personas dentro de la transacción del cambio. Devuelve cuántos avisos son nuevos. */
export async function notifyMany(tx: Tx, userIds: readonly string[], notice: Notice): Promise<number> {
  const recipients = Array.from(new Set(userIds));
  let created = 0;

  for (let start = 0; start < recipients.length; start += BATCH) {
    const rows = await tx.notifications.createManyAndReturn({
      data: recipients.slice(start, start + BATCH).map((user_id) => ({
        user_id,
        title: notice.title,
        message: notice.message,
        type: notice.type ?? 'info',
        action_url: notice.actionUrl ?? null,
        dedupe_key: notice.dedupeKey,
      })),
      skipDuplicates: true,
      select: { user_id: true },
    });
    created += rows.length;
    if (notice.email === 'none' || rows.length === 0) continue;

    const profiles = await tx.profiles.findMany({
      where: { id: { in: rows.map((row) => row.user_id) } },
      select: { id: true, email: true, notification_preferences: true },
    });
    const accepts = profiles.filter((profile) => {
      if (notice.email === 'essential') return true;
      const preferences = (profile.notification_preferences ?? {}) as Record<string, unknown>;
      return preferences[`email_${notice.email}`] !== false;
    });
    if (accepts.length === 0) continue;

    const { text, html } = renderEmail(notice);
    const expires_at = notice.expiresAt ?? new Date(Date.now() + (notice.email === 'essential' ? ESSENTIAL_MAIL_DAYS : OTHER_MAIL_DAYS) * DAY_MS);
    await tx.email_outbox.createMany({
      data: accepts.map((profile) => ({
        user_id: profile.id,
        to_email: profile.email,
        subject: notice.title,
        body_text: text,
        body_html: html,
        expires_at,
        deadline: notice.expiresAt ?? null,
        dedupe_key: `${notice.dedupeKey}:${profile.id}`,
      })),
      skipDuplicates: true,
    });
  }

  return created;
}

/** Avisa a una persona. Devuelve `false` si ya se le había avisado de este evento. */
export async function notify(tx: Tx, { userId, ...notice }: Notice & { userId: string }): Promise<boolean> {
  return (await notifyMany(tx, [userId], notice)) > 0;
}

/** Avisa a quienes pueden resolver una tarea (cuentas activas con el permiso) */
export async function notifyTeam(
  tx: Tx,
  permission: Permission,
  { email = 'essential', ...notice }: Omit<Notice, 'email'> & { email?: EmailKind },
): Promise<void> {
  const team = await tx.profiles.findMany({
    where: { role: { in: [...PERMISSIONS[permission]] }, user: { suspended_at: null } },
    select: { id: true },
  });
  await notifyMany(tx, team.map((member) => member.id), { type: 'warning', ...notice, email });
}
