import Link from 'next/link';
import { ArrowRight, Info, ShieldCheck } from 'lucide-react';
import { SITE } from '../../config/site';
import type { PublicRaffle } from '../../lib/queries/public';
import { formatDateTime, formatPrice } from '../../lib/raffle/labels';
import { publicState } from '../../lib/raffle/public-state';
import { Badge, Notice } from '../ui/kit';
import { FavoriteButton } from './favorite-button';
import { GoalProgress } from './goal-progress';
import { RaffleStateNotice } from './raffle-state-notice';
import { ShareButtons } from './share-buttons';

type Props = {
  raffle: PublicRaffle;
  now: Date;
  /** Lo lleva el botón fijo del celular */
  id: string;
  isAuthenticated: boolean;
  favorite: boolean;
};

/** El talón del boleto: precio, fecha y botón primero, para que se vean siempre; lo demás, después */
export function BuyPanel({ raffle, now, id, isAuthenticated, favorite }: Props) {
  const state = publicState(raffle, now);
  const isOpen = state.key === 'open';
  const drawn = state.key === 'drawn' || state.key === 'completed';
  // En pausa la fecha puede haber pasado sin sorteo
  const late = state.key === 'paused' && raffle.draw_date !== null && new Date(raffle.draw_date) <= now;
  const byPlan = raffle.entry_mode === 'subscribers_only';

  return (
    <aside className="buy-side" aria-label="Participar">
      <div className="buy-content">
        <div id={id} tabIndex={-1} className="buy-panel">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <p className="font-semibold">{byPlan ? 'Participas con' : 'Cada boleto'}</p>
              <Badge tone={state.tone} className="text-sm">{state.label}</Badge>
            </div>
            <p className="ticket-number buy-price">{byPlan ? 'Tu plan' : formatPrice(raffle.ticket_price)}</p>
          </div>
          {state.key !== 'pending_result' && state.key !== 'canceled' && (
            <dl className="buy-facts">
              {isOpen && !byPlan && raffle.end_date && <div><dt>Compra hasta el</dt><dd>{formatDateTime(raffle.end_date)}</dd></div>}
              <div><dt>{drawn ? 'Se sorteó el' : late ? 'Estaba previsto para el' : 'Se sortea el'}</dt><dd>{formatDateTime(raffle.draw_date)}</dd></div>
              {raffle.total_winners > 1 && <div><dt>Ganadores</dt><dd>{raffle.total_winners}</dd></div>}
            </dl>
          )}

          {isOpen && byPlan && (
            <>
              <Notice tone="info" icon={Info}>En este sorteo participan automáticamente las personas con un plan activo.</Notice>
              <TicketLink href="/app/planes">Ver planes</TicketLink>
            </>
          )}
          {isOpen && !byPlan && (
            <>
              <TicketLink href={`/app/sorteos/${raffle.id}/comprar`}>Comprar boletos</TicketLink>
              <p className="text-[0.9375rem]">{isAuthenticated ? 'Elige la cantidad de boletos y verás el total antes de pagar.' : 'Te pediremos iniciar sesión o crear una cuenta gratis.'}</p>
            </>
          )}
          {drawn && <TicketLink href={`/resultados/${raffle.id}`}>Ver resultados y verificar</TicketLink>}
          {!isOpen && !drawn && <RaffleStateNotice raffle={raffle} />}
          {!isOpen && !drawn && ['verifying', 'closed'].includes(raffle.status) && <TicketLink href={`/sorteos/${raffle.id}/en-vivo`}>Seguir el sorteo en vivo</TicketLink>}
        </div>

        <GoalProgress percent={raffle.goal_percent} rule={{ postponeDays: raffle.postpone_days, postponed: raffle.postponed_count > 0 }} />

        <p className="buy-safety">
          <ShieldCheck aria-hidden />
          Paga solo con los datos que te mostramos dentro de tu cuenta. Nunca te pediremos pagos por mensajes privados.
        </p>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="font-semibold">Comparte este sorteo</p>
            {isOpen && <FavoriteButton raffleId={raffle.id} initialFavorite={favorite} isAuthenticated={isAuthenticated} />}
          </div>
          <ShareButtons url={`${SITE.url}/sorteos/${raffle.id}`} title={raffle.title} />
        </div>
      </div>
    </aside>
  );
}

/** El mismo botón con forma de boleto de las páginas de acceso (`TicketSubmit`), como enlace */
function TicketLink({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href} className="auth-submit">
      <span className="auth-submit-body">{children}</span>
      <span className="auth-submit-stub"><ArrowRight aria-hidden /></span>
    </Link>
  );
}
