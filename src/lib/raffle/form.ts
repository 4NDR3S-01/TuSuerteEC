import type { RaffleInput } from '../actions/admin';
import { fromLocalInput, toLocalInput } from '../datetime-input';
import type { RafflePhotoInput } from './photos';

/** Lógica de los formularios de sorteo. El servidor vuelve a validar todo: aquí solo se avisa antes. */

/** Foto en el formulario. `transparent` solo se conoce si el servidor midió el archivo. */
export type FormPhoto = RafflePhotoInput & { transparent?: boolean | null };

export type RaffleFormState = {
  title: string;
  description: string;
  prize_description: string;
  prize_category: string;
  photos: FormPhoto[];
  /** Monto que recibe cada ganador (solo categoría de dinero) */
  cash_amount: string;
  start_date: string;
  end_date: string;
  draw_date: string;
  entry_mode: string;
  total_winners: string;
  max_entries_per_user: string;
  ticket_price: string;
  min_tickets: string;
  /** Dinero mínimo en dólares */
  min_amount: string;
  prize_cost: string;
  extra_costs: string;
  is_trending: boolean;
  terms: string;
};
export type FormErrors = Partial<Record<keyof RaffleFormState, string>>;
export type FormStep = 'premio' | 'dinero' | 'fechas' | 'revisar';

export const EMPTY_RAFFLE_FORM: RaffleFormState = {
  title: '', description: '', prize_description: '', prize_category: 'other', photos: [], cash_amount: '', start_date: '', end_date: '', draw_date: '', entry_mode: 'tickets_only',
  total_winners: '1', max_entries_per_user: '', ticket_price: '', min_tickets: '', min_amount: '', prize_cost: '', extra_costs: '', is_trending: false, terms: '',
};

export type EditableRaffle = {
  title: string; description: string | null; prize_description: string; prize_category: string | null; photos: Array<RafflePhotoInput & { width?: number | null; transparent?: boolean }>; cash_amount: number | null;
  start_date: string | null; end_date: string | null; draw_date: string | null; entry_mode: string; total_winners: number; max_entries_per_user: number | null;
  ticket_price: number | null; min_tickets: number | null; min_amount_cents: number | null; prize_cost: number | null; extra_costs: number | null; is_trending: boolean; terms: string | null;
};

const text = (value: number | null) => (value === null ? '' : String(value));

export function toRaffleForm(raffle: EditableRaffle): RaffleFormState {
  return {
    title: raffle.title, description: raffle.description ?? '', prize_description: raffle.prize_description, prize_category: raffle.prize_category ?? 'other', photos: raffle.photos.map(({ url, caption, width, transparent }) => ({ url, caption, transparent: width == null ? null : Boolean(transparent) })), cash_amount: text(raffle.cash_amount),
    start_date: toLocalInput(raffle.start_date), end_date: toLocalInput(raffle.end_date), draw_date: toLocalInput(raffle.draw_date), entry_mode: raffle.entry_mode,
    total_winners: String(raffle.total_winners), max_entries_per_user: text(raffle.max_entries_per_user), ticket_price: text(raffle.ticket_price), min_tickets: text(raffle.min_tickets), min_amount: raffle.min_amount_cents === null ? '' : String(raffle.min_amount_cents / 100),
    prize_cost: text(raffle.prize_cost), extra_costs: text(raffle.extra_costs), is_trending: raffle.is_trending, terms: raffle.terms ?? '',
  };
}

const number = (value: string) => (value.trim() ? Number(value) : null);

export function toRaffleInput(form: RaffleFormState): RaffleInput {
  const free = form.entry_mode === 'subscribers_only';
  return {
    title: form.title, description: form.description || null, prize_description: form.prize_description, prize_category: form.prize_category, photos: form.photos.map(({ url, caption }) => ({ url, caption })), cash_amount: form.prize_category === 'cash' ? number(form.cash_amount) : null,
    start_date: fromLocalInput(form.start_date), end_date: fromLocalInput(form.end_date), draw_date: fromLocalInput(form.draw_date), entry_mode: form.entry_mode,
    total_winners: Number(form.total_winners), max_entries_per_user: number(form.max_entries_per_user), ticket_price: free ? null : number(form.ticket_price), min_tickets: free ? null : number(form.min_tickets), min_amount: free ? null : number(form.min_amount),
    prize_cost: number(form.prize_cost), extra_costs: number(form.extra_costs), is_trending: form.is_trending, terms: form.terms || null,
  };
}

/** Mueve una foto de lugar sin tocar el arreglo original. Con un destino fuera de rango, no cambia nada. */
export function movePhoto<T>(photos: T[], from: number, to: number): T[] {
  const valid = (index: number) => Number.isInteger(index) && index >= 0 && index < photos.length;
  if (!valid(from) || !valid(to) || from === to) return [...photos];
  const next = [...photos];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/**
 * Coloca una foto recién subida según el orden en que se eligieron los archivos, sin tocar lo que la persona ya movió.
 * Va después de la anterior elegida que ya está puesta (`before`, la más cercana primero) o antes de la siguiente
 * (`after`); si ninguna está, al final.
 */
export function insertInOrder<T extends { url: string }>(photos: T[], photo: T, before: string[], after: string[]): T[] {
  const next = [...photos];
  for (const url of before) {
    const index = next.findIndex((item) => item.url === url);
    if (index >= 0) return (next.splice(index + 1, 0, photo), next);
  }
  for (const url of after) {
    const index = next.findIndex((item) => item.url === url);
    if (index >= 0) return (next.splice(index, 0, photo), next);
  }
  return [...next, photo];
}

const wholeFrom = (value: string, min: number, max: number) => /^\d+$/.test(value.trim()) && Number(value) >= min && Number(value) <= max;

export function validateStep(form: RaffleFormState, step: FormStep, opts: { reviewHours: number; now: Date }): FormErrors {
  if (step === 'revisar') return { ...validateStep(form, 'premio', opts), ...validateStep(form, 'dinero', opts), ...validateStep(form, 'fechas', opts) };
  const errors: FormErrors = {};

  if (step === 'premio') {
    if (!form.title.trim()) errors.title = 'Escribe el título.';
    if (!form.prize_description.trim()) errors.prize_description = 'Describe qué recibe el ganador.';
    if (form.prize_category === 'cash' && form.cash_amount.trim() && !(Number(form.cash_amount) > 0)) errors.cash_amount = 'Escribe un monto mayor que cero.';
  }

  if (step === 'dinero') {
    if (form.entry_mode !== 'subscribers_only') {
      const price = Number(form.ticket_price);
      if (!form.ticket_price.trim()) errors.ticket_price = 'Indica el precio por boleto.';
      else if (!(price > 0 && price <= 10_000)) errors.ticket_price = 'El precio debe ser mayor que cero.';
      if (!form.min_tickets.trim()) errors.min_tickets = 'Indica cuántos boletos hay que vender como mínimo.';
      else if (!wholeFrom(form.min_tickets, 1, 1_000_000)) errors.min_tickets = 'La meta debe ser un número entero de boletos.';
      if (!form.min_amount.trim()) errors.min_amount = 'Indica cuánto dinero hay que reunir como mínimo.';
      else if (!(Number(form.min_amount) >= 0.01 && Number(form.min_amount) <= 10_000_000)) errors.min_amount = 'Escribe un monto mayor que cero.';
    }
    for (const field of ['prize_cost', 'extra_costs'] as const) {
      if (form[field].trim() && !(Number(form[field]) >= 0 && Number(form[field]) <= 10_000_000)) errors[field] = 'Escribe un valor válido.';
    }
  }

  if (step === 'fechas') {
    const [start, end, draw] = [form.start_date, form.end_date, form.draw_date].map((value) => (fromLocalInput(value) ? new Date(fromLocalInput(value)!).getTime() : null));
    const gapHours = opts.reviewHours + 1;
    if (!end) errors.end_date = 'Indica cuándo cierra la participación.';
    else if (end <= opts.now.getTime()) errors.end_date = 'La fecha de cierre ya pasó.';
    if (start && end && start >= end) errors.start_date = 'La apertura debe ser antes del cierre.';
    if (!draw) errors.draw_date = 'Indica cuándo se sortea.';
    else if (end && draw < end + gapHours * 3_600_000) errors.draw_date = `Deja al menos ${gapHours} horas entre el cierre y el sorteo: es el tiempo para revisar los últimos pagos.`;
    if (!wholeFrom(form.total_winners, 1, 1000)) errors.total_winners = 'Indica un número entre 1 y 1000.';
    if (form.max_entries_per_user.trim() && !wholeFrom(form.max_entries_per_user, 1, 1_000_000)) errors.max_entries_per_user = 'Escribe un número entero o déjalo vacío.';
  }
  return errors;
}

/** Campos que ya no se pueden cambiar, con el motivo. Debe coincidir con `assertSafeRaffleChange` del servidor. */
export function lockedFields(raffle: { status: string; hasParticipants: boolean; ticketsOnlyGoal?: boolean }): FormErrors {
  const { status } = raffle;
  const finished = status === 'drawn' || status === 'completed';
  if (!raffle.hasParticipants && !finished && !['verifying', 'closed'].includes(status)) return {};

  const reason = finished ? 'El sorteo ya se realizó.' : status === 'closed' ? 'La lista de boletos ya está cerrada.' : status === 'verifying' ? 'La venta ya terminó.' : 'Ya hay participaciones con estas condiciones.';
  const locked: FormErrors = { entry_mode: reason, ticket_price: reason, prize_description: reason, prize_category: reason, cash_amount: reason, start_date: reason };
  // Agregarle una meta de dinero cambiaría lo que aceptaron los participantes
  if (raffle.ticketsOnlyGoal) locked.min_amount = 'Este sorteo se publicó con meta solo de boletos.';
  if (status !== 'active') locked.end_date = reason;
  if (status === 'closed' || finished) locked.total_winners = reason;
  if (finished) Object.assign(locked, { draw_date: reason, max_entries_per_user: reason, min_tickets: reason, min_amount: reason });
  return locked;
}
