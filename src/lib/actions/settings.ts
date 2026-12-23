'use server';

import { revalidatePath } from 'next/cache';
import { recordAudit } from '../audit';
import { AuthorizationError, requirePermission } from '../auth/get-user';
import { prisma } from '../db';
import { mailConfigured, sendMail } from '../mail';
import { isUuid } from '../queries/page';
import { SettingsError, parseSettings, saveSettings, type SettingsGroup } from '../settings';

type ActionResult = { success: boolean; error?: string };

export async function updateSettings(group: SettingsGroup, value: unknown): Promise<ActionResult> {
  try {
    const admin = await requirePermission('settings.manage');
    const clean = parseSettings(group, value);
    const before = await saveSettings(group, clean, admin.id);
    await recordAudit({ actorId: admin.id, actorRole: admin.role, action: 'settings.update', entityType: 'settings', entityId: group, data: { from: before, to: clean } });
    revalidatePath('/', 'layout');
    return { success: true };
  } catch (error) {
    if (error instanceof SettingsError || error instanceof AuthorizationError) return { success: false, error: error.message };
    console.error('[settings]', error);
    return { success: false, error: 'No se pudo guardar la configuración.' };
  }
}

/** Envía un correo de prueba al administrador que lo pide (nunca a otra dirección) */
export async function sendTestMail(): Promise<ActionResult> {
  try {
    const admin = await requirePermission('settings.manage');
    if (!mailConfigured()) return { success: false, error: 'Falta configurar SMTP en el servidor (SMTP_HOST y los datos de tu cuenta de envío).' };
    await sendMail({ to: admin.email, subject: 'Correo de prueba de TuSuerte', text: 'Si lees esto, los avisos por correo funcionan.' });
    return { success: true };
  } catch (error) {
    if (error instanceof AuthorizationError) return { success: false, error: error.message };
    console.error('[settings] correo de prueba', error);
    return { success: false, error: 'El servidor de correo rechazó el envío. Revisa los datos SMTP.' };
  }
}

/** Días que un correo reintentado puede esperar en la cola */
const RETRY_MAIL_DAYS = 3;

/** Cambia correos fallidos y lo registra. Sin `id`, todos. */
async function resolveFailedMails(kind: 'retry' | 'dismiss', id?: string): Promise<ActionResult> {
  try {
    const admin = await requirePermission('settings.manage');
    const all = id === undefined;
    if (!all && !isUuid(id)) return { success: false, error: 'Correo no encontrado.' };
    const now = new Date();
    const data = kind === 'dismiss'
      ? { status: 'expired' }
      : { status: 'pending', attempts: 0, next_attempt_at: now, expires_at: new Date(now.getTime() + RETRY_MAIL_DAYS * 86_400_000) };
    const count = await prisma.$transaction(async (tx) => {
      const changed = await tx.email_outbox.updateMany({ where: { status: 'failed', ...(all ? {} : { id }) }, data });
      if (changed.count > 0) {
        await recordAudit({ actorId: admin.id, actorRole: admin.role, action: kind === 'retry' ? 'mail.retry' : 'mail.dismiss', entityType: 'mail', entityId: id, data: all ? { count: changed.count } : undefined }, tx);
      }
      return changed.count;
    });
    if (count === 0) return { success: false, error: all ? 'No hay correos fallidos.' : 'Este correo ya no está entre los fallidos.' };
    revalidatePath('/administrador', 'layout');
    return { success: true };
  } catch (error) {
    if (error instanceof AuthorizationError) return { success: false, error: error.message };
    console.error('[settings] correos fallidos', error);
    return { success: false, error: 'No se pudo completar. Intenta nuevamente.' };
  }
}

export async function retryMail(id: string): Promise<ActionResult> {
  return resolveFailedMails('retry', String(id));
}

export async function dismissMail(id: string): Promise<ActionResult> {
  return resolveFailedMails('dismiss', String(id));
}

export async function retryAllMails(): Promise<ActionResult> {
  return resolveFailedMails('retry');
}
