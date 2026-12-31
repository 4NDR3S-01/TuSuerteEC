/**
 * Algoritmo de selección de ganadores verificable ("sha256-v2"; "sha256-v1" en los sorteos anteriores).
 *
 * Funciona igual en el servidor (Node) y en el navegador (Web Crypto), para que cualquier persona
 * pueda recalcular el resultado desde la página pública del sorteo.
 *
 * Procedimiento:
 *  1. Al cerrar el sorteo se genera una semilla secreta de 256 bits y se publica su huella
 *     `compromiso = SHA-256(semilla)`. También se publica `huellaBoletos = SHA-256(boletos)`, donde
 *     `boletos` son los números participantes ordenados y unidos por "\n".
 *  2. Al ejecutar el sorteo se revela la semilla. Para cada puesto p = 1..k se calcula
 *     `h = SHA-256("semilla:huellaBoletos:p:intento")`, se toman sus primeros 4 bytes como entero sin
 *     signo `x` y, si `x` cae dentro del mayor múltiplo de `n` (boletos restantes) menor que 2^32,
 *     el ganador es el boleto restante en la posición `x mod n`; si no, se repite con `intento + 1`
 *     (muestreo por rechazo: sin sesgo de módulo). El boleto elegido sale de la lista.
 *  3. El suplente de un puesto sale del mismo orden. En v1 es el boleto que sigue al último usado. En v2 es
 *     el primero sin usar que no sea de alguien que ya perdió ese puesto; los que se saltan por eso se
 *     publican junto al suplente y siguen disponibles para otros puestos.
 *
 * Como el compromiso se publica antes de conocer la semilla y la lista de boletos queda fija al cierre,
 * nadie puede elegir una semilla a conveniencia después de ver los participantes.
 */

export const DRAW_ALGORITHM = 'sha256-v2';
/** Sorteos publicados antes de excluir del puesto a quien lo perdió: conservan sus reglas */
export const LEGACY_DRAW_ALGORITHM = 'sha256-v1';

/** Versiones que publican lo necesario para repetir el cálculo */
export function isVerifiable(algorithm: string | null): boolean {
  return algorithm === DRAW_ALGORITHM || algorithm === LEGACY_DRAW_ALGORITHM;
}

const UINT32_RANGE = 2 ** 32;

function toHex(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function sha256(text: string): Promise<ArrayBuffer> {
  return globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
}

export async function sha256Hex(text: string): Promise<string> {
  return toHex(await sha256(text));
}

/** Normaliza la lista de boletos: únicos y ordenados de forma estable */
export function normalizeTickets(ticketNumbers: readonly string[]): string[] {
  return Array.from(new Set(ticketNumbers)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export async function computeEntriesHash(ticketNumbers: readonly string[]): Promise<string> {
  return sha256Hex(normalizeTickets(ticketNumbers).join('\n'));
}

export async function computeCommitment(seed: string): Promise<string> {
  return sha256Hex(seed);
}

/** Genera una semilla de 256 bits en hexadecimal */
export function generateSeed(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Devuelve los números de boleto ganadores en orden de puesto (1°, 2°, ...) */
export async function selectWinningTickets(
  ticketNumbers: readonly string[],
  winnersCount: number,
  seed: string,
): Promise<string[]> {
  const remaining = normalizeTickets(ticketNumbers);
  const entriesHash = await computeEntriesHash(remaining);
  const total = Math.min(Math.max(0, Math.floor(winnersCount)), remaining.length);
  const winners: string[] = [];

  for (let position = 1; position <= total; position += 1) {
    const n = remaining.length;
    const limit = UINT32_RANGE - (UINT32_RANGE % n);

    for (let attempt = 0; ; attempt += 1) {
      const digest = new DataView(await sha256(`${seed}:${entriesHash}:${position}:${attempt}`));
      const value = digest.getUint32(0);
      if (value < limit) {
        const [winner] = remaining.splice(value % n, 1);
        winners.push(winner);
        break;
      }
    }
  }

  return winners;
}

/**
 * Suplente en v2: el primer boleto del cálculo que nadie usó y que no es de quien ya perdió ese puesto.
 * `null` si no queda ninguno.
 */
export async function selectSubstitute(params: {
  ticketNumbers: readonly string[];
  seed: string;
  /** Boletos que ya ocuparon algún puesto */
  used: ReadonlySet<string>;
  /** Boletos de las personas que perdieron este puesto */
  excluded: ReadonlySet<string>;
}): Promise<{ ticket: string; drawOrder: number; skipped: string[] } | null> {
  const { used, excluded } = params;
  // El elegido no puede estar más allá de todos los usados y excluidos juntos
  const order = await selectWinningTickets(params.ticketNumbers, new Set([...used, ...excluded]).size + 1, params.seed);
  const index = order.findIndex((ticket) => !used.has(ticket) && !excluded.has(ticket));
  if (index === -1) return null;
  return { ticket: order[index], drawOrder: index + 1, skipped: order.slice(0, index).filter((ticket) => !used.has(ticket)) };
}

export type DrawVerification = {
  commitmentMatches: boolean;
  entriesHashMatches: boolean;
  winnersMatch: boolean;
  recomputedWinners: string[];
  /** Boletos anteriores a los publicados que no ocuparon un puesto */
  skippedTickets: string[];
};

/** Recalcula un sorteo publicado y compara cada dato con lo registrado */
export async function verifyDraw(params: {
  seed: string;
  commitment: string;
  entriesHash: string;
  ticketNumbers: readonly string[];
  winningTickets: readonly string[];
  /** Orden en el cálculo de cada boleto; sin él se asume 1, 2, 3… Los suplentes pueden dejar saltos. */
  drawOrders?: readonly number[];
  algorithm?: string;
  /** v2: boletos que se saltaron, publicados junto a cada suplente */
  skippedTickets?: readonly string[];
}): Promise<DrawVerification> {
  const drawOrders = params.drawOrders ?? params.winningTickets.map((_, index) => index + 1);
  const [commitment, entriesHash, order] = await Promise.all([
    computeCommitment(params.seed),
    computeEntriesHash(params.ticketNumbers),
    selectWinningTickets(params.ticketNumbers, Math.max(0, ...drawOrders), params.seed),
  ]);

  const recomputedWinners = drawOrders.map((position) => order[position - 1]);
  const published = new Set(drawOrders);
  const skippedTickets = order.filter((_, index) => !published.has(index + 1));
  // En v2 ningún salto puede quedar sin explicación
  const declared = new Set(params.skippedTickets ?? []);
  const explained = params.algorithm !== DRAW_ALGORITHM || skippedTickets.every((ticket) => declared.has(ticket));

  return {
    commitmentMatches: commitment === params.commitment,
    entriesHashMatches: entriesHash === params.entriesHash,
    winnersMatch: explained && published.size === params.winningTickets.length && recomputedWinners.join(',') === params.winningTickets.join(','),
    recomputedWinners,
    skippedTickets,
  };
}
