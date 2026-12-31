import {
  Banknote,
  Car,
  Dumbbell,
  Gamepad2,
  Gift,
  House,
  Plane,
  Smartphone,
  type LucideIcon,
} from 'lucide-react';

/** Textos e iconos compartidos por toda la interfaz para sorteos, pagos y premios */

export const RAFFLE_STATUS: Record<string, { label: string; tone: 'neutral' | 'success' | 'warning' | 'info' | 'accent' }> = {
  draft: { label: 'Borrador', tone: 'neutral' },
  active: { label: 'Abierto', tone: 'success' },
  verifying: { label: 'Verificando pagos', tone: 'warning' },
  closed: { label: 'Cerrado · por sortear', tone: 'warning' },
  drawn: { label: 'Sorteado', tone: 'info' },
  completed: { label: 'Finalizado', tone: 'neutral' },
  canceled: { label: 'Cancelado', tone: 'neutral' },
};

export const ENTRY_MODES: Record<string, { label: string; description: string }> = {
  tickets_only: {
    label: 'Compra de boletos',
    description: 'Participas comprando boletos. Cada boleto es una oportunidad.',
  },
  subscribers_only: {
    label: 'Solo suscriptores',
    description: 'Participan automáticamente quienes tienen un plan activo. No se venden boletos.',
  },
  hybrid: {
    label: 'Boletos y suscriptores',
    description: 'Puedes comprar boletos y, si tienes un plan activo, también participas automáticamente.',
  },
};

export const PRIZE_CATEGORIES: Record<string, { label: string; icon: LucideIcon }> = {
  electronics: { label: 'Tecnología', icon: Smartphone },
  vehicles: { label: 'Vehículos', icon: Car },
  travel: { label: 'Viajes', icon: Plane },
  cash: { label: 'Efectivo', icon: Banknote },
  home: { label: 'Hogar', icon: House },
  entertainment: { label: 'Entretenimiento', icon: Gamepad2 },
  sports: { label: 'Deportes', icon: Dumbbell },
  other: { label: 'Otros', icon: Gift },
};

export function prizeCategory(category: string | null | undefined) {
  return PRIZE_CATEGORIES[category ?? 'other'] ?? PRIZE_CATEGORIES.other;
}

export const PAYMENT_STATUS: Record<string, { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info' }> = {
  awaiting: { label: 'Falta el comprobante', tone: 'info' },
  pending: { label: 'En revisión', tone: 'warning' },
  expired: { label: 'Venció sin comprobante', tone: 'neutral' },
  approved: { label: 'Aprobado', tone: 'success' },
  completed: { label: 'Aprobado', tone: 'success' },
  rejected: { label: 'Rechazado', tone: 'danger' },
  canceled: { label: 'Cancelado', tone: 'neutral' },
};

export const REFUND_STATUS: Record<string, { label: string; tone: 'neutral' | 'success' | 'warning' | 'info' }> = {
  requested: { label: 'Falta la cuenta bancaria', tone: 'warning' },
  ready: { label: 'Por transferir', tone: 'info' },
  paid: { label: 'Devuelto', tone: 'success' },
  dismissed: { label: 'Cerrada', tone: 'neutral' },
};

export const ROLE_LABELS: Record<string, string> = { admin: 'Administrador', staff: 'Staff', participant: 'Participante' };

export const ACCOUNT_TYPES: Record<string, string> = { savings: 'Ahorros', checking: 'Corriente' };

/** Lo que ve el público: no revela cómo va el contacto con el ganador */
export const PUBLIC_WINNER_STATUS: Record<string, { label: string; tone: 'neutral' | 'success' | 'warning' | 'info' }> = {
  pending_contact: { label: 'Por aceptar', tone: 'warning' },
  contacted: { label: 'Por aceptar', tone: 'warning' },
  accepted: { label: 'Premio aceptado', tone: 'info' },
  prize_delivered: { label: 'Premio entregado', tone: 'success' },
};

export const FORFEIT_REASONS: Record<string, string> = {
  no_response: 'No respondió en el plazo',
  declined: 'Renunció',
  disqualified: 'Descalificado',
};

export const WINNER_STATUS: Record<string, { label: string; tone: 'neutral' | 'success' | 'warning' | 'info' }> = {
  pending_contact: { label: 'Por contactar', tone: 'warning' },
  contacted: { label: 'Esperando respuesta', tone: 'info' },
  accepted: { label: 'Aceptado', tone: 'info' },
  prize_delivered: { label: 'Premio entregado', tone: 'success' },
  forfeited: { label: 'Perdió el puesto', tone: 'neutral' },
};

/** Etapa para el equipo: distingue a quien todavía no se llamó de quien no respondió */
export function winnerStage(winner: { status: string; contact_attempts: number | null }) {
  if (winner.status === 'pending_contact' && (winner.contact_attempts ?? 0) > 0) return { label: 'Sin respuesta', tone: 'warning' as const };
  return WINNER_STATUS[winner.status] ?? WINNER_STATUS.pending_contact;
}

/** Lo que tiene que hacer el equipo ahora con esta persona */
export function winnerNextStep(winner: { status: string; contact_attempts: number | null }): string | null {
  if (winner.status === 'pending_contact') return (winner.contact_attempts ?? 0) > 0 ? 'Falta hablar con esta persona: todavía no contesta.' : 'Falta avisarle que ganó.';
  if (winner.status === 'contacted') return 'Ya sabe que ganó. Falta que acepte el premio.';
  if (winner.status === 'accepted') return 'Aceptó. Falta entregarle el premio.';
  return null;
}

/** "Juan Pérez Gómez" → "Juan P." (protege la identidad del ganador en páginas públicas) */
export function abbreviateName(fullName: string | null | undefined) {
  const parts = String(fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Participante';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[1].charAt(0).toUpperCase()}.`;
}

export { formatDate, formatDateTime, formatPrice, formatShortDate } from '../format';
