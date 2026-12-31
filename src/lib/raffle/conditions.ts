import { formatDateTime, formatPrice } from '../format';

/** Lo que aceptó quien ya compró. Sirve en el formulario (antes y después) y en el aviso a compradores. */
export type Conditions = {
  end_date: Date | string | null;
  draw_date: Date | string | null;
  total_winners: number;
  max_entries_per_user: number | null;
  min_tickets: number | null;
  min_amount_cents: number | null;
  terms: string | null;
};

export type ConditionChange = { label: string; from: string; to: string; /** Frase del aviso: nunca dice de cuánto es la meta */ notice: string };

const LOWER_GOAL = 'Bajó la meta para realizar el sorteo.';
/** Los formularios envían fechas con precisión de minutos */
const minuteOf = (date: Date | string | null) => (date ? Math.floor(new Date(date).getTime() / 60_000) : null);
const limit = (value: number | null) => (value === null ? 'Sin límite' : `${value} por persona`);

export function conditionChanges(before: Conditions, after: Conditions): ConditionChange[] {
  const changes: ConditionChange[] = [];
  const dates = [['end_date', 'Cierre de la venta', 'La venta cierra'], ['draw_date', 'Fecha del sorteo', 'El sorteo será']] as const;
  for (const [key, label, phrase] of dates) {
    if (minuteOf(before[key]) === minuteOf(after[key])) continue;
    changes.push({ label, from: formatDateTime(before[key]), to: formatDateTime(after[key]), notice: `${phrase} el ${formatDateTime(after[key])}.` });
  }
  if (before.total_winners !== after.total_winners) {
    changes.push({ label: 'Ganadores', from: String(before.total_winners), to: String(after.total_winners), notice: `Ahora habrá ${after.total_winners} ganadores.` });
  }
  if (before.max_entries_per_user !== after.max_entries_per_user) {
    changes.push({
      label: 'Máximo de boletos', from: limit(before.max_entries_per_user), to: limit(after.max_entries_per_user),
      notice: after.max_entries_per_user === null ? 'Ya no hay un máximo de boletos por persona.' : `Cada persona puede tener hasta ${after.max_entries_per_user} boletos.`,
    });
  }
  if (before.min_tickets !== after.min_tickets) {
    changes.push({ label: 'Meta de boletos', from: String(before.min_tickets ?? 'Sin meta'), to: String(after.min_tickets ?? 'Sin meta'), notice: LOWER_GOAL });
  }
  if (before.min_amount_cents !== after.min_amount_cents) {
    const money = (cents: number | null) => (cents === null ? 'Sin meta' : formatPrice(cents / 100));
    changes.push({ label: 'Meta de dinero', from: money(before.min_amount_cents), to: money(after.min_amount_cents), notice: LOWER_GOAL });
  }
  if ((before.terms ?? '').trim() !== (after.terms ?? '').trim()) {
    changes.push({ label: 'Condiciones adicionales', from: before.terms?.trim() || 'Ninguna', to: after.terms?.trim() || 'Ninguna', notice: 'Cambiaron las condiciones adicionales: puedes leerlas en la página del sorteo.' });
  }
  return changes;
}

export const conditionsNotice = (changes: ConditionChange[]) => Array.from(new Set(changes.map((change) => change.notice))).join(' ');

/** Qué fechas hay que elegir de nuevo al reanudar: las que pasaron durante la pausa */
export function datesToRenew(raffle: { status: string; end_date: Date | string | null; draw_date: Date | string | null }, now: Date): Array<'end_date' | 'draw_date'> {
  const past = (date: Date | string | null) => date !== null && new Date(date) <= now;
  if (raffle.status === 'active') return past(raffle.end_date) ? ['end_date', 'draw_date'] : [];
  return ['verifying', 'closed'].includes(raffle.status) && past(raffle.draw_date) ? ['draw_date'] : [];
}
