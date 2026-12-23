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
