/** Operaciones con dinero en centavos enteros para evitar errores de coma flotante */

export function toCents(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100);
}

export function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

/** Hasta dos decimales: lo que se puede cobrar de verdad */
export const isExact = (value: number): boolean => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;

/** «12», «12,5» o «12.50» en centavos. `null` si no es un importe con hasta dos decimales. */
export function parseCents(text: string): number | null {
  const clean = text.trim().replace(',', '.');
  return /^\d{1,7}(\.\d{1,2})?$/.test(clean) ? toCents(Number(clean)) : null;
}

export function formatMoney(value: number, currency = 'USD') {
  return new Intl.NumberFormat('es-EC', { style: 'currency', currency }).format(value);
}
