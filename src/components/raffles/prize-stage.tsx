import type { CSSProperties } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import type { PublicRaffle } from '../../lib/queries/public';
import { prizeCategory } from '../../lib/raffle/labels';
import { openingFor, prizeFigure } from '../../lib/site/opening';
import { BigTitle } from '../site/big-title';
import { Scene } from '../site/scene';
import { PrizeImage } from './prize-image';

/**
 * Apertura del detalle: el premio como en la portada, pero nunca se queda quieta ni tapa la compra.
 * El dibujo de la categoría espera detrás de la foto: se ve si no hay foto o si no carga.
 */
export function PrizeStage({ raffle, buyable }: { raffle: PublicRaffle; buyable: boolean }) {
  const opening = openingFor(raffle);
  const [photo] = raffle.photos;
  const picture = !photo ? 'none' : opening === 'amount' ? (photo.transparent ? 'float' : 'expand') : opening;
  const Drawing = prizeCategory(raffle.prize_category).icon;
  const figure = opening === 'amount' ? prizeFigure(raffle.cash_amount ?? 0) : null;
  const tall = Boolean(photo?.width && photo.height && photo.width < photo.height);

  return (
    <Scene color="orange" className="prize-stage">
      {/* Sin compra, el panel asoma en la primera pantalla del celular: dice qué pasa con el sorteo */}
      <div className="prize-stage-body" data-tall={tall ? '' : undefined} data-short={buyable ? undefined : ''}>
        <div className="prize-stage-title">
          <Link href="/sorteos" className="prize-back"><ArrowLeft aria-hidden /> Todos los sorteos</Link>
          {figure ? (
            <>
              <h1 className="prize-stage-name">{raffle.title}</h1>
              {/* El dinero no se anima: se lee bien en todo momento */}
              <p className="ticket-number prize-stage-figure" data-cents={figure.includes(',') ? '' : undefined} style={{ '--figure': figure.length } as CSSProperties}>{figure}</p>
              {raffle.total_winners > 1 && <p className="prize-stage-each">para cada ganador</p>}
            </>
          ) : (
            <BigTitle as="h1">{raffle.title}</BigTitle>
          )}
        </div>
        <div className="prize-picture" data-picture={picture} data-expand={picture === 'expand' ? '' : undefined} data-enter={picture === 'side' || picture === 'float' ? picture : undefined}>
          <Drawing strokeWidth={0.75} aria-hidden />
          {photo && <PrizeImage url={photo.url} width={photo.width} height={photo.height} alt={`Premio: ${raffle.prize_description}`} sizes={tall ? '(max-width: 1023px) 100vw, 40vw' : '(max-width: 1023px) 130vw, 75vw'} priority />}
        </div>
      </div>
    </Scene>
  );
}
