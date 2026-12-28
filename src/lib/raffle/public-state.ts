import { formatDate } from '../format';

/**
 * El estado que ve el público. Parte del estado guardado, pero tiene en cuenta las fechas:
 * un sorteo vencido cuyo proceso automático aún no corrió no se muestra como abierto.
 * Los paneles del equipo siguen usando RAFFLE_STATUS y raffleStage.
 */
export type PublicStateKey = 'open' | 'upcoming' | 'paused' | 'sale_closed' | 'verifying' | 'closed' | 'pending_result' | 'drawn' | 'completed' | 'canceled';

export type StateInput = { status: string; start_date: string | null; end_date: string | null; draw_date: string | null; automation_paused_at?: string | null };

export type PublicState = { key: PublicStateKey; label: string; tone: 'neutral' | 'success' | 'warning' | 'info' };

const FIXED: Record<Exclude<PublicStateKey, 'upcoming'>, PublicState> = {
  open: { key: 'open', label: 'Abierto', tone: 'success' },
  paused: { key: 'paused', label: 'En pausa', tone: 'warning' },
  sale_closed: { key: 'sale_closed', label: 'Venta cerrada', tone: 'warning' },
  verifying: { key: 'verifying', label: 'Verificando pagos', tone: 'warning' },
  closed: { key: 'closed', label: 'Cerrado · por sortear', tone: 'warning' },
  pending_result: { key: 'pending_result', label: 'Resultado pendiente', tone: 'warning' },
  drawn: { key: 'drawn', label: 'Sorteado', tone: 'info' },
  completed: { key: 'completed', label: 'Finalizado', tone: 'neutral' },
  canceled: { key: 'canceled', label: 'Cancelado', tone: 'neutral' },
};

const reached = (value: string | null, now: Date) => value !== null && new Date(value).getTime() <= now.getTime();

export function publicState(raffle: StateInput, now: Date): PublicState {
  const { status } = raffle;
  if (status === 'canceled' || status === 'drawn' || status === 'completed') return FIXED[status];
  if (raffle.automation_paused_at) return FIXED.paused;
  if (reached(raffle.draw_date, now)) return FIXED.pending_result;
  if (status === 'verifying' || status === 'closed') return FIXED[status];
  if (reached(raffle.end_date, now)) return FIXED.sale_closed;
  if (raffle.start_date && !reached(raffle.start_date, now)) {
    return { key: 'upcoming', label: `Abre el ${formatDate(raffle.start_date)}`, tone: 'info' };
  }
  return FIXED.open;
}

/** Entre abiertos gana el primero (el arreglo ya viene ordenado); sin abiertos, el que abre antes */
export function pickFeatured<T extends StateInput>(raffles: T[], now: Date): T | null {
  const open = raffles.find((raffle) => publicState(raffle, now).key === 'open');
  if (open) return open;
  const upcoming = raffles.filter((raffle) => publicState(raffle, now).key === 'upcoming');
  return upcoming.reduce<T | null>((first, raffle) => (!first || new Date(raffle.start_date!) < new Date(first.start_date!) ? raffle : first), null);
}
