/** Ecuador continental no cambia de hora: siempre UTC-5 */
const ECUADOR_OFFSET_MS = 5 * 3_600_000;

/**
 * Fin de un período que empieza en `start`, contado en hora de Ecuador.
 * Si el mes de destino es más corto, termina en su último día (31 de enero + 1 mes = 28 o 29 de febrero).
 */
export function addPlanInterval(start: Date, interval: string): Date {
  const local = new Date(start.getTime() - ECUADOR_OFFSET_MS);
  const day = local.getUTCDate();
  // Desde el día 1 el cambio de mes nunca se pasa al siguiente
  local.setUTCDate(1);
  local.setUTCMonth(local.getUTCMonth() + (interval === 'year' ? 12 : 1));
  const lastDay = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0)).getUTCDate();
  local.setUTCDate(Math.min(day, lastDay));
  return new Date(local.getTime() + ECUADOR_OFFSET_MS);
}
