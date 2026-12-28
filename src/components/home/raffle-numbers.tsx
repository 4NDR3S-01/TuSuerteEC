import type { CSSProperties, ReactNode } from 'react';
import type { PublicRaffle } from '../../lib/queries/public';
import { formatDate, formatPrice } from '../../lib/raffle/labels';
import type { SceneColor } from '../../lib/site/scene-colors';
import { BigTitle } from '../site/big-title';
import { SCENE_WRAP, Scene } from '../site/scene';

/** Los datos del sorteo en cifras grandes, separados como los boletos de un talonario. El dinero no se anima: siempre se lee el precio real. */
export function RaffleNumbers({ raffle, color }: { raffle: PublicRaffle; color: SceneColor }) {
  const goal = raffle.goal_percent;
  return (
    <Scene color={color}>
      <div className={SCENE_WRAP}>
        <BigTitle className="numbers-title">El sorteo, en cifras</BigTitle>
        <dl className="numbers">
          {raffle.entry_mode === 'subscribers_only' ? (
            <Row label="Participas con" value="Tu plan" />
          ) : (
            <Row label="Cada boleto" value={formatPrice(raffle.ticket_price)} />
          )}
          <Row label="Se sortea el" value={formatDate(raffle.draw_date)} />
          <Row label="Se reparte entre" value={`${raffle.total_winners} ${raffle.total_winners === 1 ? 'ganador' : 'ganadores'}`} count={raffle.total_winners > 1 ? raffle.total_winners : null} />
          {goal === 0 && (
            <div data-reveal="rise">
              <dt>Avance de la meta</dt>
              <dd className="text-lg">Aún en 0 %</dd>
            </div>
          )}
          {goal !== null && goal > 0 && (
            <Row label={goal >= 100 ? 'Meta alcanzada' : 'Avance de la meta'} value={`${goal} %`} count={goal}>
              <span className="numbers-bar" aria-hidden><span style={{ transform: `scaleX(${goal / 100})` }} /></span>
            </Row>
          )}
        </dl>
      </div>
    </Scene>
  );
}

function Row({ label, value, count, children }: { label: string; value: string; count?: number | null; children?: ReactNode }) {
  return (
    <div data-reveal="rise">
      <dt>{label}</dt>
      <dd>
        <span className="ticket-number" style={{ '--length': value.length } as CSSProperties} data-count={count ?? undefined}>{value}</span>
        {children}
      </dd>
    </div>
  );
}
