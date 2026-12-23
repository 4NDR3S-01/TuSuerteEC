/**
 * Datos fijos del sitio. El contacto y los datos del organizador se editan en
 * Administración → Configuración (ver `src/lib/settings`).
 */

function env(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export const SITE = {
  name: 'TuSuerte',
  description:
    'Sorteos en línea en Ecuador con reglas claras, pagos verificados por nuestro equipo y resultados que cualquiera puede comprobar.',
  url: env(process.env.NEXT_PUBLIC_APP_URL) ?? 'http://localhost:3000',
  /** Indica si un abogado revisó los textos legales; mientras sea falso se muestra un aviso */
  legalReviewed: process.env.NEXT_PUBLIC_LEGAL_REVIEWED === 'true',
  /** Fecha de la última actualización de los documentos legales */
  legalUpdatedAt: '2026-12-22T12:00:00-05:00',
} as const;

export function whatsappUrl(number: string, text?: string) {
  const digits = number.replace(/\D/g, '');
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

export function instagramUrl(handle: string) {
  return handle.startsWith('http') ? handle : `https://www.instagram.com/${handle.replace(/^@/, '')}`;
}
