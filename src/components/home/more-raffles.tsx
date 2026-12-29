import type { CSSProperties } from 'react';
import Link from 'next/link';
import type { PublicRaffle } from '../../lib/queries/public';
import { prizeCategory } from '../../lib/raffle/labels';
import { publicState } from '../../lib/raffle/public-state';
import { drawSentence, openingAction, prizeFigure } from '../../lib/site/opening';
import type { SceneColor } from '../../lib/site/scene-colors';
import { widestWord } from '../../lib/site/title-scale';
import { PrizeImage } from '../raffles/prize-image';
import { BigTitle } from '../site/big-title';
import { SCENE_WRAP, Scene } from '../site/scene';

/** Los demás sorteos: cada uno es la foto de su premio con el boleto encima */
export function MoreRaffles({ raffles, color, now }: { raffles: PublicRaffle[]; color: SceneColor; now: Date }) {
  if (raffles.length === 0) return null;
  return (
    <Scene id="sorteos" color={color}>
      <div className={SCENE_WRAP}>
        <BigTitle className="more-title">Más sorteos</BigTitle>
        <ul className="more-raffles">
          {raffles.map((raffle) => <li key={raffle.id} data-reveal="rise"><Raffle raffle={raffle} now={now} /></li>)}
        </ul>
        <Link href="/sorteos" className="mt-8 inline-flex min-h-11 items-center text-lg font-bold underline underline-offset-4">Buscar y filtrar sorteos</Link>
      </div>
    </Scene>
  );
}

function Raffle({ raffle, now }: { raffle: PublicRaffle; now: Date }) {
  const [photo] = raffle.photos;
  const Drawing = prizeCategory(raffle.prize_category).icon;
  const state = publicState(raffle, now);
  const figure = raffle.prize_category === 'cash' && raffle.cash_amount ? prizeFigure(raffle.cash_amount) : null;
  const each = raffle.total_winners > 1 && 'para cada ganador';
  const byPlan = raffle.entry_mode === 'subscribers_only';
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
          <p>{state.key === 'upcoming' ? state.label : drawSentence(raffle.draw_date)}</p>
        </div>
        <p className={byPlan ? 'more-raffle-plan' : 'ticket-number more-raffle-price'}>{openingAction(raffle, now).price}</p>
      </div>
    </article>
  );
}
