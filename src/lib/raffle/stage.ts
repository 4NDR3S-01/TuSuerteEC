import { formatDateTime } from '../format';

/**
 * En qué punto está un sorteo, qué falta ahora y qué hará el sistema después.
 * Única fuente para la bandeja, la ficha y el panel del participante. Sirve en el servidor y en el navegador.
 */
export type StageKey = 'draft' | 'sale' | 'review' | 'draw' | 'acceptance' | 'delivery';

export const STAGES: ReadonlyArray<{ key: StageKey; label: string }> = [
  { key: 'draft', label: 'Borrador' },
  { key: 'sale', label: 'Venta' },
  { key: 'review', label: 'Revisión' },
  { key: 'draw', label: 'Sorteo' },
  { key: 'acceptance', label: 'Aceptación' },
  { key: 'delivery', label: 'Entrega' },
];

export type StageInput = {
  status: string;
  endDate: Date | null;
  drawDate: Date | null;
  pausedAt: Date | null;
  pauseReason: string | null;
  postponedCount: number;
  cancelReason: string | null;
  pendingPayments: number;
  winners: Array<{ status: string; claimDeadline: Date | null }>;
};

export type StageInfo = {
  /** Vacío si se canceló */
  current: StageKey | null;
  done: StageKey[];
  now: string;
  next: string | null;
  notice: { tone: 'warning' | 'danger' | 'neutral'; text: string } | null;
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const before = (key: StageKey) => STAGES.slice(0, STAGES.findIndex((stage) => stage.key === key)).map((stage) => stage.key);

export function raffleStage(input: StageInput, now: Date, audience: 'team' | 'public'): StageInfo {
  const step = describe(input, now, audience);
  const done = input.status === 'completed' ? STAGES.map((stage) => stage.key) : step.current ? before(step.current) : [];
  const running = !['draft', 'completed', 'canceled'].includes(input.status);

  if (input.status === 'canceled') return { ...step, done, notice: input.cancelReason ? { tone: 'neutral', text: `Motivo: ${input.cancelReason}` } : null };
  if (running && input.pausedAt) {
    const reason = audience === 'team' && input.pauseReason ? `: ${input.pauseReason}` : '';
    return { ...step, done, next: null, notice: { tone: 'danger', text: `En pausa${reason}. Nada avanza hasta que se reanude.` } };
  }
  if (running && input.postponedCount > 0 && ['active', 'verifying'].includes(input.status)) {
    return { ...step, done, notice: { tone: 'warning', text: 'Postergado una vez. Si no llega a la meta, se cancela y se devuelve el dinero.' } };
  }
  return { ...step, done, notice: null };
}

function describe(input: StageInput, now: Date, audience: 'team' | 'public'): Pick<StageInfo, 'current' | 'now' | 'next'> {
  switch (input.status) {
    case 'draft':
      return { current: 'draft', now: 'Falta publicarlo para empezar a vender.', next: null };
    case 'active':
      if (input.endDate && input.endDate <= now) return { current: 'sale', now: 'La venta terminó.', next: 'En unos minutos pasará a revisión de pagos.' };
      return { current: 'sale', now: 'Se venden boletos.', next: input.endDate ? `La venta cierra sola el ${formatDateTime(input.endDate)}.` : null };
    case 'verifying': {
      const pending = input.pendingPayments;
      if (audience === 'public') return { current: 'review', now: 'Verificamos los últimos pagos.', next: 'Al terminar se confirma si el sorteo sigue en su fecha.' };
      return {
        current: 'review',
        now: pending > 0 ? `${pending === 1 ? 'Falta' : 'Faltan'} ${plural(pending, 'pago por revisar', 'pagos por revisar')}.` : 'Todos los pagos están revisados.',
        next: 'Al terminar, el sistema cierra la lista si se llegó a la meta; si no, posterga o cancela.',
      };
    }
    case 'closed':
      return { current: 'draw', now: 'Cerrado: la lista de boletos ya no cambia.', next: input.drawDate ? `Se sortea solo el ${formatDateTime(input.drawDate)}.` : null };
    case 'drawn': {
      const waiting = input.winners.filter((winner) => ['pending_contact', 'contacted'].includes(winner.status));
      if (waiting.length > 0) {
        const deadline = waiting.map((winner) => winner.claimDeadline).filter(Boolean).sort((a, b) => a!.getTime() - b!.getTime())[0];
        return {
          current: 'acceptance',
          now: waiting.length === 1 ? 'Falta que acepte 1 ganador.' : `Falta que acepten ${waiting.length} ganadores.`,
          next: deadline ? `Si no responde hasta el ${formatDateTime(deadline)}, pasa a un suplente.` : null,
        };
      }
      const toDeliver = input.winners.filter((winner) => winner.status === 'accepted').length;
      return {
        current: 'delivery',
        now: toDeliver > 0 ? `${toDeliver === 1 ? 'Falta' : 'Faltan'} entregar ${plural(toDeliver, 'premio', 'premios')}.` : 'No quedan premios por entregar.',
        next: 'Al entregar todos los premios, finalizará solo.',
      };
    }
    case 'completed':
      return { current: 'delivery', now: 'Finalizado: no quedan premios por entregar.', next: null };
    case 'canceled':
      return { current: null, now: 'Cancelado.', next: null };
    default:
      return { current: null, now: 'Estado desconocido.', next: null };
  }
}
