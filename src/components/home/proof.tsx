import type { CSSProperties } from 'react';
import Link from 'next/link';
import { abbreviateName, formatDate } from '../../lib/raffle/labels';
import type { SceneColor } from '../../lib/site/scene-colors';
import { BigTitle } from '../site/big-title';
import { SCENE_WRAP, Scene } from '../site/scene';

export type LatestResult = { id: string; title: string; drawnAt: string | null; ticket: string; winner: string | null };

/** «Compruébalo»: el último boleto ganador y las dudas de quien aún no confía */
export function Proof({ copy, latest, color }: { /** Textos de la portada */ copy: (key: string) => string; latest: LatestResult | null; color: SceneColor }) {
  return (
    <Scene id="transparencia" color={color}>
      <div className={SCENE_WRAP}>
        <BigTitle className="proof-title">{copy('proof_title')}</BigTitle>
        {latest ? (
          <div className="proof-result">
            <p className="proof-ticket">
              <span className="font-bold">Último boleto ganador</span>
              <span className="ticket-number" style={{ '--length': latest.ticket.length } as CSSProperties}>{latest.ticket}</span>
            </p>
            <div>
              <p className="text-xl leading-relaxed">{abbreviateName(latest.winner)} ganó {latest.title}{latest.drawnAt ? ` el ${formatDate(latest.drawnAt)}` : ''}.</p>
              <Link href={`/resultados/${latest.id}`} className="site-cta mt-6 inline-flex min-h-13 items-center rounded-full px-7 font-bold">Repetir el cálculo de este sorteo</Link>
            </div>
          </div>
        ) : (
          <p className="mt-8 max-w-2xl text-xl leading-relaxed">{copy('proof_empty')}</p>
        )}
        <dl className="proof-doubts">
          {[1, 2, 3].map((doubt) => (
            <div key={doubt} data-reveal="rise">
              <dt>{copy(`doubt${doubt}_title`)}</dt>
              <dd>{copy(`doubt${doubt}_text`)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Scene>
  );
}
