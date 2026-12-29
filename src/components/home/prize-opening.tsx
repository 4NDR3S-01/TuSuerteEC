import type { CSSProperties } from 'react';
import type { PublicRaffle } from '../../lib/queries/public';
import { prizeCategory } from '../../lib/raffle/labels';
import { openingFor, prizeFigure, titleTuck } from '../../lib/site/opening';
import type { SceneColor } from '../../lib/site/scene-colors';
import { textWidth, widestWord } from '../../lib/site/title-scale';
import { PrizeImage } from '../raffles/prize-image';
import { BigTitle } from '../site/big-title';
import { Scene } from '../site/scene';
import { PrizeTicket } from './prize-ticket';

/**
 * Primera pantalla: el premio. El título va detrás de la foto y lo que hay que leer para participar, en un boleto
 * de papel que flota encima. Así ningún texto depende de los colores de la foto, ni cuando llena la pantalla.
 */
export function PrizeOpening({ raffle, color, now, id }: { raffle: PublicRaffle; color: SceneColor; now: Date; id?: string }) {
  const opening = openingFor(raffle);
  const [photo] = raffle.photos;
  // El monto manda sobre la foto, pero no la esconde: también crece, o flota si no tiene fondo
  const picture = !photo ? null : opening === 'amount' ? (photo.transparent ? 'float' : 'expand') : opening;
  const Drawing = prizeCategory(raffle.prize_category).icon;
  const figure = prizeFigure(raffle.cash_amount ?? 0);
  const size = { '--width': textWidth(raffle.title).toFixed(2), '--word': widestWord(raffle.title).toFixed(2), '--lines': raffle.title.trim().includes(' ') ? 2 : 1, '--tuck': titleTuck(raffle.title), '--figure': figure.length } as CSSProperties;
  const alt = `Premio: ${raffle.prize_description}`;
  const ratio = photo?.width && photo.height ? photo.width / photo.height : 1.5;
  const sizes = '(max-aspect-ratio: 1/1) 130vw, 100vw';
  // En el celular la foto se ve primero en su marco, a algo más de la mitad de su tamaño: el archivo de 960 px alcanza y llega antes.
  // El navegador multiplica estas medidas por la densidad de la pantalla. Una foto muy ancha pide el siguiente desde el principio.
  const startSizes = `(max-aspect-ratio: 1/1) clamp(max(74vw, 260px), ${Math.round(ratio * 20)}vh, 130vw), ${sizes}`;

  return (
    <Scene id={id} color={color} pin={picture === 'expand' ? 1 : undefined} className="opening-scene">
      <div className="opening" data-opening={opening} data-picture={picture ?? 'none'} data-short={raffle.title.length <= 22 ? '' : undefined} style={size}>
        <div className="opening-title">
          {opening === 'amount' ? <Amount title={raffle.title} figure={figure} winners={raffle.total_winners} /> : <BigTitle as="h1">{raffle.title}</BigTitle>}
        </div>
        {picture === 'expand' && (
          <div data-expand className="opening-photo" style={{ '--ratio': ratio } as CSSProperties}>
            <PrizeImage url={photo.url} width={photo.width} height={photo.height} alt={alt} sizes={sizes} startSizes={startSizes} priority />
          </div>
        )}
        {(picture === 'side' || picture === 'float') && (
          <div data-enter={picture} className="opening-product">
            <PrizeImage url={photo.url} width={photo.width} height={photo.height} alt={alt} sizes={picture === 'side' ? '100vw' : '(max-aspect-ratio: 1/1) 90vw, 50vw'} priority />
          </div>
        )}
        {!picture && <Drawing className="opening-drawing" strokeWidth={0.75} aria-hidden />}
        <PrizeTicket raffle={raffle} now={now} />
      </div>
    </Scene>
  );
}

/** El monto no se anima: el dinero se lee bien en todo momento */
function Amount({ title, figure, winners }: { title: string; figure: string; winners: number }) {
  return (
    <>
      <h1 className="opening-name">{title}</h1>
      <p className="opening-amount">
        <span className="ticket-number">{figure}</span>
        {winners > 1 && <span className="opening-each">para cada ganador</span>}
      </p>
    </>
  );
}
