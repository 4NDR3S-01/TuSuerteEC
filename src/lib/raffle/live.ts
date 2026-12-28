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

/** Cuánto esperar hasta la próxima consulta; `null` si ya no habrá cambios */
export function nextCheck(state: LiveState, now: number): number | null {
  if (state.status === 'drawn') return AFTER_DRAW_MS;
  if (isLiveOver(state.status)) return null;
  return pollInterval(state.drawDate && !state.paused ? new Date(state.drawDate).getTime() - now : Infinity);
}
