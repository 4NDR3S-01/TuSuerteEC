import { publicState, type PublicState } from './public-state';

/** Estado público del sorteo en vivo. Se usa en el servidor y en el navegador: no importar la base de datos aquí. */
export type LiveState = {
  status: string;
  serverNow: string;
  drawDate: string | null;
  commitment: string | null;
  paused: boolean;
  /** Vacío hasta el cierre: durante la venta permitiría deducir la meta */
  ticketCount: number | null;
  winners: Array<{ position: number; ticket: string; name: string }>;
};

/** Cada cuánto consultar según lo que falta para el sorteo */
export function pollInterval(msUntilDraw: number): number {
  return msUntilDraw > 120_000 ? 30_000 : 3_000;
}

/** Ya no habrá cambios que esperar */
export function isLiveOver(status: string): boolean {
  return ['drawn', 'completed', 'canceled'].includes(status);
}

/** Lo que ve el público a esta hora. Las fechas de venta no llegan aquí: «Abierto» solo significa que falta el cierre. */
export function livePublicState(state: LiveState, now: number): PublicState {
  return publicState(
    { status: state.status, start_date: null, end_date: null, draw_date: state.drawDate, automation_paused_at: state.paused ? state.serverNow : null },
    new Date(now),
  );
}

/** Un ganador puede perder el puesto días después del sorteo */
const AFTER_DRAW_MS = 300_000;

/** El sorteo vencido que sigue sin resultado se consulta cada vez menos */
function overdueInterval(msOverdue: number): number {
  if (msOverdue > 86_400_000) return 300_000;
  return msOverdue > 600_000 ? 30_000 : 0;
}

/**
 * Cuánto esperar hasta la próxima consulta; `null` si ya no habrá cambios. Con fallos seguidos la espera se duplica,
 * y se reparte al azar (±25 %) para que quienes miran a la vez no vuelvan todos juntos.
 */
export function nextCheck(state: LiveState, now: number, failures = 0, random: () => number = Math.random): number | null {
  if (isLiveOver(state.status) && state.status !== 'drawn') return null;
  const left = state.drawDate && !state.paused ? new Date(state.drawDate).getTime() - now : Infinity;
  const drawn = state.status === 'drawn';
  const overdue = drawn ? 0 : overdueInterval(-left);
  const regular = drawn ? AFTER_DRAW_MS : Math.max(pollInterval(left), overdue);
  if (failures === 0 && overdue === 0) return regular;

  // Cerca de la hora se insiste más: el resultado está por salir
  const limit = Math.max(regular, regular === pollInterval(0) ? 15_000 : 120_000);
  const wait = Math.min(regular * 2 ** failures, limit) * (0.75 + random() / 2);
  // Una espera larga termina cuando empieza el tramo rápido
  const untilFast = left - 120_000;
  return !drawn && untilFast > 0 ? Math.max(pollInterval(0), Math.min(wait, untilFast)) : wait;
}

/** Puestos sin ganador entre los que se sortearon */
export function vacantPlaces(places: number, taken: number[]): number[] {
  return Array.from({ length: places }, (_, index) => index + 1).filter((place) => !taken.includes(place));
}
