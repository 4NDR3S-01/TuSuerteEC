import Link from 'next/link';
import type { RaffleCardData } from './raffle-card';
import { GoalProgress } from './goal-progress';
import { formatDate, formatPrice, prizeCategory } from '../../lib/raffle/labels';

/** Un sorteo por fila, con forma de boleto: se ve igual de completo con uno que con veinte */
export function RaffleTicket({ raffle, headingLevel: Heading = 'h3' }: { raffle: RaffleCardData; headingLevel?: 'h2' | 'h3' }) {
  const { icon: Icon, label } = prizeCategory(raffle.prize_category);
  const byPlan = raffle.entry_mode === 'subscribers_only';
  const paused = Boolean(raffle.automation_paused_at);
  return (
    <article className="raffle-ticket">
      <div className="relative flex aspect-[16/8] items-center justify-center overflow-hidden bg-[color:var(--sky)] md:aspect-auto md:min-h-56">
        {raffle.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={raffle.image_url} alt={`Premio: ${raffle.prize_description}`} loading="lazy" className="absolute inset-0 size-full object-cover" />
        ) : (
          <Icon className="size-28 text-[color:var(--foreground)]" strokeWidth={1.1} aria-hidden />
        )}
      </div>
      <div className="flex min-w-0 flex-col justify-center gap-3 p-6 sm:px-8">
        <Heading className="text-2xl leading-[1.05] font-extrabold tracking-tight [overflow-wrap:anywhere] sm:text-3xl">
          <Link href={`/sorteos/${raffle.id}`} className="after:absolute after:inset-0 focus-visible:outline-none">{raffle.title}</Link>
        </Heading>
        <p className="line-clamp-2 text-[color:var(--muted-foreground)]">{raffle.prize_description}</p>
        <p className="text-sm">
          <span className="sr-only">Categoría: {label}. </span>
          {paused ? <strong>En pausa por ahora.</strong> : <>Se sortea el <strong>{formatDate(raffle.draw_date)}</strong></>}
          {raffle.total_winners > 1 && <> entre {raffle.total_winners} ganadores</>}
        </p>
        <GoalProgress percent={raffle.goal_percent ?? null} className="max-w-md" />
      </div>
      <div className="raffle-ticket-stub flex items-end justify-between gap-4 p-6 md:flex-col md:items-start">
        <p>
          <span className="block text-sm text-[color:var(--muted-foreground)]">{byPlan ? 'Participas con' : 'Cada boleto'}</span>
          <span className="ticket-number block text-5xl leading-none">{byPlan ? 'Tu plan' : formatPrice(raffle.ticket_price)}</span>
        </p>
        <span className="inline-flex min-h-12 shrink-0 items-center justify-center rounded-full bg-[color:var(--accent)] px-6 font-bold text-[#0d1b45] md:w-full" aria-hidden>{byPlan ? 'Ver sorteo' : 'Comprar boleto'}</span>
      </div>
    </article>
  );
}
