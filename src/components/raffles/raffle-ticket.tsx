import type { CSSProperties } from 'react';
import Link from 'next/link';
import type { PublicRaffle } from '../../lib/queries/public';
import { prizeCategory } from '../../lib/raffle/labels';
import { publicState } from '../../lib/raffle/public-state';
import { drawSentence, openingAction, prizeFigure } from '../../lib/site/opening';
import { widestWord } from '../../lib/site/title-scale';
import { GoalProgress } from './goal-progress';
import { PrizeImage } from './prize-image';

/** Un sorteo como la foto de su premio con el boleto encima. Con `detailed`, el boleto trae todo lo que hace falta para comparar. */
export function RaffleTicket({ raffle, now, detailed = false }: { raffle: PublicRaffle; now: Date; detailed?: boolean }) {
  const [photo] = raffle.photos;
  const { icon: Drawing, label: category } = prizeCategory(raffle.prize_category);
  const state = publicState(raffle, now);
  const figure = raffle.prize_category === 'cash' && raffle.cash_amount ? prizeFigure(raffle.cash_amount) : null;
  const each = raffle.total_winners > 1 && 'para cada ganador';
  const byPlan = raffle.entry_mode === 'subscribers_only';
  const buyable = state.key === 'open' && !byPlan;
  const price = <p className={byPlan ? 'more-raffle-plan' : 'ticket-number more-raffle-price'}>{openingAction(raffle, now).price}</p>;
  return (
    <article className="more-raffle">
      <div className="more-raffle-picture" data-transparent={photo?.transparent ? '' : undefined}>
        {figure && !photo ? (
          <p className="more-raffle-amount">
            <span className="ticket-number" style={{ '--length': figure.length } as CSSProperties}>{figure}</span>
            {each}
          </p>
        ) : (
          <Drawing strokeWidth={0.75} aria-hidden />
        )}
        {photo && <PrizeImage url={photo.url} width={photo.width} height={photo.height} alt="" sizes="(max-width: 767px) 100vw, 60vw" />}
      </div>
      <div className="more-raffle-ticket">
        <div className="more-raffle-name" style={{ '--word': widestWord(raffle.title).toFixed(2) } as CSSProperties}>
          <h3><Link href={`/sorteos/${raffle.id}`}>{raffle.title}</Link></h3>
          {/* La foto ocupa el lugar de la cifra */}
          {figure && photo && <p className="font-bold">{figure} {each}</p>}
          {detailed ? (
            <>
              <p className="line-clamp-2"><span className="sr-only">Categoría: {category}. </span>{raffle.prize_description}</p>
              <p className="raffle-list-state">
                {state.key !== 'open' && <strong>{state.label}</strong>}
                {(state.key === 'open' || state.key === 'upcoming') && <span>{drawSentence(raffle.draw_date)}</span>}
                {raffle.total_winners > 1 && <span>{raffle.total_winners} ganadores</span>}
              </p>
            </>
          ) : (
            <p>{state.key === 'upcoming' ? state.label : drawSentence(raffle.draw_date)}</p>
          )}
        </div>
        {detailed ? (
          <div className="raffle-list-foot">
            <GoalProgress percent={raffle.goal_percent} className="raffle-list-goal" />
            <div>
              {!byPlan && <p className="raffle-list-each">Cada boleto</p>}
              {price}
            </div>
            <span className="raffle-list-action" data-buy={buyable ? '' : undefined} aria-hidden>{buyable ? 'Comprar boleto' : 'Ver sorteo'}</span>
          </div>
        ) : price}
      </div>
    </article>
  );
}
