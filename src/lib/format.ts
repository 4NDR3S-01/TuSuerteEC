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

/** Tiempo transcurrido en palabras: "hace 3 horas" */
export function timeAgo(value: string | Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return 'ahora';
  const [amount, one, many] = minutes < 60 ? [minutes, 'minuto', 'minutos'] : minutes < 1440 ? [Math.floor(minutes / 60), 'hora', 'horas'] : [Math.floor(minutes / 1440), 'día', 'días'];
  return `hace ${amount} ${amount === 1 ? one : many}`;
}

/** Tiempo que falta en palabras: "Te quedan 3 días" */
export function timeLeft(value: string | Date, now: Date): string {
  const hours = Math.floor((new Date(value).getTime() - now.getTime()) / 3_600_000);
  if (hours < 1) return 'Queda menos de una hora';
  const [amount, one, many] = hours < 48 ? [hours, 'hora', 'horas'] : [Math.floor(hours / 24), 'día', 'días'];
  return `${amount === 1 ? 'Te queda' : 'Te quedan'} ${amount} ${amount === 1 ? one : many}`;
}

/** Día en Ecuador como AAAA-MM-DD, para nombres de archivo */
export function ecuadorDay(value: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit' }).format(value);
}

/** Cantidad con su nombre en singular o plural: «1 boleto», «3 boletos» */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}
