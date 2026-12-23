/*
 * Formato de fechas y montos determinista (igual en el servidor y en el navegador).
 * Intl produce textos ligeramente distintos según la versión de ICU, lo que rompe la hidratación de React.
 * Ecuador continental usa UTC-5 todo el año (sin horario de verano).
 */
const ECUADOR_OFFSET_MS = -5 * 60 * 60 * 1000;
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function ecuadorParts(value: string | Date) {
  const date = new Date(new Date(value).getTime() + ECUADOR_OFFSET_MS);
  return {
    day: date.getUTCDate(),
    month: date.getUTCMonth(),
    year: date.getUTCFullYear(),
    hours: String(date.getUTCHours()).padStart(2, '0'),
    minutes: String(date.getUTCMinutes()).padStart(2, '0'),
  };
}

export function formatDateTime(value: string | Date | null | undefined) {
  if (!value) return 'Por definir';
  const p = ecuadorParts(value);
  return `${p.day} de ${MONTHS[p.month]} de ${p.year}, ${p.hours}:${p.minutes}`;
}

export function formatDate(value: string | Date | null | undefined) {
  if (!value) return 'Por definir';
  const p = ecuadorParts(value);
  return `${p.day} de ${MONTHS[p.month]} de ${p.year}`;
}

export function formatShortDate(value: string | Date | null | undefined) {
  if (!value) return '—';
  const p = ecuadorParts(value);
  return `${p.day} ${MONTHS[p.month].slice(0, 3)}`;
}

export function formatPrice(value: number | null | undefined, currency = 'USD') {
  if (value === null || value === undefined) return '—';
  const [integer, decimals] = Math.abs(value).toFixed(2).split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const symbol = currency === 'USD' ? '$' : `${currency} `;
  return `${value < 0 ? '-' : ''}${symbol}${grouped},${decimals}`;
}
