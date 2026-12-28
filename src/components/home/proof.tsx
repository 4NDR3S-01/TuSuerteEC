import type { CSSProperties } from 'react';
import Link from 'next/link';
import { abbreviateName, formatDate } from '../../lib/raffle/labels';
import type { SceneColor } from '../../lib/site/scene-colors';
import { BigTitle } from '../site/big-title';
import { SCENE_WRAP, Scene } from '../site/scene';

const DOUBTS = [
  { question: '¿Y si no se venden suficientes boletos?', answer: 'El sorteo se posterga una sola vez y tus boletos siguen valiendo. Si tampoco llega a la meta, se cancela y te devolvemos tu dinero.' },
  { question: '¿Y si el ganador no responde?', answer: 'Tiene un plazo para aceptar. Si se vence, el premio pasa a un suplente que salió en el mismo sorteo.' },
  { question: '¿Quién ve mis datos?', answer: 'Tu comprobante solo lo ve el equipo que revisa pagos. En los resultados aparece tu nombre abreviado y tu número de boleto.' },
];

export type LatestResult = { id: string; title: string; drawnAt: string | null; ticket: string; winner: string | null };

/** «Compruébalo»: el último boleto ganador y las dudas de quien aún no confía */
export function Proof({ latest, color }: { latest: LatestResult | null; color: SceneColor }) {
  return (
    <Scene id="transparencia" color={color}>
      <div className={SCENE_WRAP}>
        <BigTitle className="proof-title">No nos creas: haz la cuenta</BigTitle>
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
          <p className="mt-8 max-w-2xl text-xl leading-relaxed">Cuando se realice el primer sorteo, aquí estará el boleto ganador con los datos para repetir el cálculo en tu navegador.</p>
        )}
        <dl className="proof-doubts">
          {DOUBTS.map((doubt) => (
            <div key={doubt.question} data-reveal="rise">
              <dt>{doubt.question}</dt>
              <dd>{doubt.answer}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Scene>
  );
}
