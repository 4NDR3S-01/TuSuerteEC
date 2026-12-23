'use server';

import { revalidatePath } from 'next/cache';
import { recordAudit } from '../audit';
import { AuthorizationError, requirePermission } from '../auth/get-user';
import { mailConfigured, sendMail } from '../mail';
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
