import type { CSSProperties } from 'react';
import type { PublicRaffle } from '../../lib/queries/public';
import { formatDate } from '../../lib/raffle/labels';
import { publicState } from '../../lib/raffle/public-state';
import { openingAction, openingFor, prizeFigure } from '../../lib/site/opening';
import { PrizeImage } from '../raffles/prize-image';
import { BigTitle } from '../site/big-title';
import { BrandMark } from '../ui/brand-mark';

/**
 * El premio destacado junto al formulario. El boleto de la marca está siempre detrás de la foto:
 * si no hay foto o no carga, queda él a la vista y la composición sigue completa.
 */
export function AuthStage({ raffle }: { raffle: PublicRaffle | null }) {
  const photo = raffle?.photos[0];
  const opening = raffle ? openingFor(raffle) : 'title';
  const floats = Boolean(photo?.transparent) && opening !== 'expand';
  const figure = opening === 'amount' ? prizeFigure(raffle.cash_amount ?? 0) : null;

  return (
    <aside className="scene auth-stage" data-color="gold" aria-label={raffle ? 'Premio destacado' : undefined} aria-hidden={raffle ? undefined : true}>
      <div className="auth-stage-title">
        {figure ? (
          <>
            <p className="auth-stage-name">{raffle.title}</p>
            <p className="ticket-number auth-stage-figure" style={{ '--figure': figure.length } as CSSProperties}>{figure}</p>
            {raffle.total_winners > 1 && <p className="font-bold">para cada ganador</p>}
          </>
        ) : (
          <BigTitle>{raffle?.title ?? 'Cada boleto tiene un número único'}</BigTitle>
        )}
      </div>
      <div className="auth-picture" data-floats={floats || undefined}>
        <BrandTicket />
        {photo && (
          <PrizeImage url={photo.url} width={photo.width} height={photo.height} alt={`Premio: ${raffle.prize_description}`} sizes="(min-width: 900px) 62vw, 100vw" priority />
        )}
      </div>
      {raffle && <PrizeFacts raffle={raffle} />}
    </aside>
  );
}

/** Lo que hay que saber del sorteo, en un boleto de papel. Sin enlaces: aquí la tarea es el formulario. */
function PrizeFacts({ raffle }: { raffle: PublicRaffle }) {
  const now = new Date();
  const { price } = openingAction(raffle, now);
  const state = publicState(raffle, now);
  return (
    <div className="auth-facts">
      <BrandMark className="auth-facts-mark" />
      <p className="auth-facts-name">{raffle.title}</p>
      {raffle.entry_mode === 'subscribers_only' ? (
        <p className="auth-facts-price auth-facts-plan">{price}</p>
      ) : (
        <p className="auth-facts-price"><span className="ticket-number">{price}</span> cada boleto</p>
      )}
      <div className="auth-facts-date">
        {state.key === 'upcoming' && <p>{state.label}</p>}
        <p>{raffle.draw_date ? `Se sortea el ${formatDate(raffle.draw_date)}` : 'Fecha del sorteo por definir'}</p>
      </div>
    </div>
  );
}

/** El mismo boleto de la película de la portada, dibujado con letras. No lleva número: ninguno sería de verdad. */
function BrandTicket() {
  return (
    <div className="brand-ticket" aria-hidden>
      <div className="brand-ticket-body">
        <svg viewBox="150 128 124 118" className="brand-ticket-star"><path fill="currentColor" stroke="currentColor" strokeWidth="17" strokeLinejoin="round" d="M211.5 133 231 180.5l52 6.500-37.500 35 11.500 49.500-45.500-22-46 22 11.500-49.500-37.500-35 52-6.500Z" /></svg>
        <p className="brand-ticket-name">Tu<br />Suerte</p>
        <p className="brand-ticket-line">Boleto de participación</p>
      </div>
      <div className="brand-ticket-stub"><BrandMark /></div>
    </div>
  );
}
