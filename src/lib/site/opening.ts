import { formatDate, formatPrice } from '../format';
import type { PublicRaffle } from '../queries/public';
import type { RafflePhoto } from '../raffle/photos';
import { publicState } from '../raffle/public-state';

/** Cómo se presenta el premio: entra de lado, flota, se expande, o el protagonista es el monto o el título */
export type Opening = 'side' | 'float' | 'expand' | 'amount' | 'title';

export function openingFor({ prize_category, photos, cash_amount }: { prize_category: string | null; photos: RafflePhoto[]; cash_amount: number | null }): Opening {
  if (prize_category === 'cash' && cash_amount) return 'amount';
  if (photos.length === 0) return 'title';
  if (!photos[0].transparent || prize_category === 'travel' || prize_category === 'cash') return 'expand';
  return prize_category === 'vehicles' ? 'side' : 'float';
}

/** Botón y precio del sorteo que protagoniza la portada */
export function openingAction(raffle: PublicRaffle, now: Date): { label: string; href: string; price: string } {
  const byPlan = raffle.entry_mode === 'subscribers_only';
  const price = byPlan ? 'Incluido en tu plan' : formatPrice(raffle.ticket_price);
  const href = `/sorteos/${raffle.id}`;
  if (publicState(raffle, now).key === 'upcoming') return { label: 'Ver el premio', href, price };
  return byPlan ? { label: 'Ver planes', href: '/app/planes', price } : { label: 'Participar', href, price };
}

/** El monto de un premio en letras gigantes: los centavos solo se escriben si los hay */
export const prizeFigure = (amount: number) => formatPrice(amount).replace(/,00$/, '');

/** Cuánto tapa la foto al título, en em: el pie de las letras, o casi nada si alguna baja de la línea y perdería su forma */
export const titleTuck = (title: string) => (/[gjpqyçQJ,;()$@_]/.test(title) ? -0.05 : 0.17);

export const drawSentence = (drawDate: string | null) => (drawDate ? `Se sortea el ${formatDate(drawDate)}` : 'Fecha del sorteo por definir');
