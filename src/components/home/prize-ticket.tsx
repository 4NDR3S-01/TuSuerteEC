import Link from 'next/link';
import type { PublicRaffle } from '../../lib/queries/public';
import { formatDate } from '../../lib/raffle/labels';
import { publicState } from '../../lib/raffle/public-state';
import { openingAction } from '../../lib/site/opening';

/** El boleto del premio: el precio y la fecha en el cuerpo, y el talón que se arranca para participar */
export function PrizeTicket({ raffle, now }: { raffle: PublicRaffle; now: Date }) {
  const { label, href, price } = openingAction(raffle, now);
  const state = publicState(raffle, now);
  const draw = raffle.draw_date ? `Se sortea el ${formatDate(raffle.draw_date)}` : 'Fecha del sorteo por definir';
  return (
    <div className="prize-ticket">
      <div className="prize-ticket-body">
        {raffle.entry_mode === 'subscribers_only' ? (
          <p className="prize-ticket-plan">{price}</p>
        ) : (
          <p><span className="ticket-number prize-ticket-price">{price}</span> cada boleto</p>
        )}
        <div className="prize-ticket-terms">
          {state.key === 'upcoming' && <p className="font-bold">{state.label}</p>}
          <p className={state.key === 'upcoming' ? '' : 'font-bold'}>{draw}</p>
          <p>Solo para mayores de 18 años</p>
        </div>
      </div>
      <Link href={href} className="prize-ticket-stub"><span>{label}</span></Link>
    </div>
  );
}
