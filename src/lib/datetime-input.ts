/** Los formularios trabajan siempre en hora de Ecuador continental (UTC-5 todo el año), aunque el equipo use otra zona */
const ECUADOR_OFFSET_MS = 5 * 3_600_000;

/** Convierte una fecha ISO al formato de <input type="datetime-local"> */
export function toLocalInput(iso: string | null | undefined) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - ECUADOR_OFFSET_MS).toISOString().slice(0, 16);
}

/** Convierte el valor de un <input type="datetime-local"> a ISO; vacío o incompleto es nulo */
export function fromLocalInput(value: string) {
  const date = new Date(`${value}-05:00`);
  return value && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
}
