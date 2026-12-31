import 'server-only';

import { cache } from 'react';
import { prisma, toPlain } from '../db';
import { getContactSettings, getOrganizerSettings } from '../settings';

/** Datos del negocio para las páginas: una sola consulta por visita aunque los usen varios componentes */
export const loadContact = cache(getContactSettings);
export const loadOrganizer = cache(getOrganizerSettings);

/**
 * Lo que acompaña a una página no puede tumbarla: si la consulta falla se registra y se usa `fallback`.
 * Lo que la página necesita para decir la verdad (plazos, responsable legal) se consulta sin esto.
 */
export async function orElse<T, F>(what: string, load: () => Promise<T>, fallback: F): Promise<T | F> {
  try {
    return await load();
  } catch (error) {
    console.error(`[sitio] no se pudo cargar ${what}`, error);
    return fallback;
  }
}

/** Evento en vivo marcado como alerta (solo uno a la vez) */
export const loadAnnouncement = () =>
  orElse('el aviso del evento en vivo', async () => {
    const event = await prisma.live_events.findFirst({
      where: { show_as_alert: true, is_visible: true, status: { in: ['scheduled', 'live'] } },
      select: { id: true, title: true, description: true, start_at: true, stream_url: true, status: true, countdown_start_at: true },
      orderBy: { start_at: 'asc' },
    });
    return event ? toPlain(event) : null;
  }, null);

/** Sin planes activos la portada no tiene esa sección, y el menú no debe llevar a ella */
export const loadHasPlans = () =>
  orElse('los planes', async () => (await prisma.plans.findFirst({ where: { is_active: true }, select: { id: true } })) !== null, true);

/** Contacto y organizador para el pie; sin ellos el pie sale igual */
export async function loadFooter() {
  const [contact, organizer] = await Promise.all([orElse('el contacto', loadContact, null), orElse('el organizador', loadOrganizer, null)]);
  return { contact, organizer };
}
