export type Page<T> = { rows: T[]; total: number; page: number; pages: number };

export const PAGE_SIZE = 25;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID_PATTERN.test(value);

/** Página pedida en la dirección; cualquier valor extraño es la primera */
export const pageParam = (value: string | undefined): number => Math.max(1, Math.floor(Number(value)) || 1);

/** Ajusta la página a las que existen y calcula qué filas pedir */
export function pageRange(total: number, page: number) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const current = Math.min(Math.max(1, page), pages);
  return { page: current, pages, skip: (current - 1) * PAGE_SIZE, take: PAGE_SIZE };
}

/** Texto buscado: sin el carácter nulo, que la base de datos rechaza, y con un largo razonable */
export function searchTerm(q: string | null | undefined): string | null {
  return q?.replaceAll('\0', '').trim().slice(0, 100).trim() || null;
}

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Parámetros de la dirección como textos sueltos: si alguno se repite, vale el primero */
export async function readParams(searchParams: SearchParams | undefined): Promise<Record<string, string | undefined>> {
  return Object.fromEntries(Object.entries((await searchParams) ?? {}).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]));
}

/** El valor pedido si está entre los permitidos; si no, el primero */
export function oneOf<T extends string>(value: string | undefined, allowed: readonly T[]): T {
  return allowed.includes(value as T) ? (value as T) : allowed[0];
}
