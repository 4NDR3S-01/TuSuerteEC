'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { ArrowLeft, ExternalLink, WifiOff } from 'lucide-react';
import { formatDateTime, plural } from '../../lib/format';
import { isLiveOver, livePublicState, nextCheck, type LiveState } from '../../lib/raffle/live';
import type { SceneColor } from '../../lib/site/scene-colors';
import { BigTitle } from '../site/big-title';
import { SCENE_WRAP, Scene } from '../site/scene';
import { WinnerTicket } from './winner-ticket';

type Props = { raffleId: string; title: string; prize: string; initial: LiveState; streamUrl: string | null };

/** Una consulta que no responde en este tiempo cuenta como conexión perdida */
const REQUEST_TIMEOUT_MS = 10_000;
/** La página acaba de llegar del servidor, y la consulta puede devolver algo de un segundo antes: se espera un poco */
const FIRST_CHECK_MS = 3_000;

/** Pantalla del sorteo en vivo: la espera y, en cuanto está guardado, el resultado */
export function LiveDraw({ raffleId, title, prize, initial, streamUrl }: Props) {
  const [state, setState] = useState(initial);
  const [reconnecting, setReconnecting] = useState(false);
  // Se usa la hora del servidor: el reloj del dispositivo puede estar mal
  const [now, setNow] = useState(() => new Date(initial.serverNow).getTime());
  const offset = useRef(0);
  const latest = useRef(initial);
  // Quien llega después del sorteo ve el resultado sin la entrada
  const [witnessed, setWitnessed] = useState(false);
  const over = isLiveOver(state.status);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let request: AbortController | undefined;

    const check = async () => {
      clearTimeout(timer);
      request?.abort();
      if (document.hidden || nextCheck(latest.current, 0) === null) return;
      const current = new AbortController();
      request = current;
      const limit = setTimeout(() => current.abort(), REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch(`/api/sorteos/${raffleId}/estado`, { cache: 'no-store', signal: current.signal });
        if (!response.ok) throw new Error(String(response.status));
        const next = (await response.json()) as LiveState;
        if (request !== current) return;
        offset.current = new Date(next.serverNow).getTime() - Date.now();
        if (!isLiveOver(latest.current.status) && isLiveOver(next.status)) setWitnessed(true);
        latest.current = next;
        setState(next);
        setNow(Date.now() + offset.current);
        setReconnecting(false);
      } catch {
        // La reemplazó otra consulta o la página se cerró
        if (request !== current) return;
        setReconnecting(true);
      } finally {
        clearTimeout(limit);
      }
      const wait = nextCheck(latest.current, Date.now() + offset.current);
      if (wait !== null) timer = setTimeout(check, wait);
    };
    const onReturn = () => void check();

    offset.current = new Date(initial.serverNow).getTime() - Date.now();
    timer = setTimeout(check, FIRST_CHECK_MS);
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('online', onReturn);
    return () => {
      clearTimeout(timer);
      request?.abort();
      request = undefined;
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('online', onReturn);
    };
  }, [raffleId, initial]);

  useEffect(() => {
    if (over) return;
    const timer = setInterval(() => setNow(Date.now() + offset.current), 1000);
    return () => clearInterval(timer);
  }, [over]);

  const { key } = livePublicState(state, now);
  const drawn = key === 'drawn' || key === 'completed';
  const stopped = key === 'paused' || key === 'canceled';
  const color: SceneColor = drawn ? 'gold' : stopped ? 'sky' : 'night';
  const view = describe(state, now);

  return (
    <>
      <Scene color={color} className={`live ${witnessed && drawn ? 'live-revealed' : ''}`}>
        <div className={`${SCENE_WRAP} live-stage`}>
          <div className="live-head">
            <Link href={`/sorteos/${raffleId}`} className="inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline">
              <ArrowLeft className="size-4" aria-hidden /> Ver el sorteo
            </Link>
            <BigTitle as="h1">{title}</BigTitle>
            <p className="mt-3 text-lg">{prize}</p>
          </div>

          {reconnecting && !over && (
            <p className="live-offline">
              <WifiOff className="size-5 shrink-0" aria-hidden />
              <span><strong>Reconectando</strong>. Perdimos la conexión por un momento. El sorteo sigue su curso y el resultado aparecerá aquí.</span>
            </p>
          )}

          <div className="live-main">
            {drawn ? (
              <Winners winners={state.winners} />
            ) : view.left !== null ? (
              <>
                <h2 className="live-lead">Falta para el sorteo</h2>
                <Countdown left={view.left} />
              </>
            ) : (
              <BigTitle key={view.headline} className="live-headline">{view.headline}</BigTitle>
            )}
            {view.detail && <p className="live-detail">{view.detail}</p>}
          </div>

          <div className="live-foot">
            {drawn ? (
              <Link href={`/resultados/${raffleId}`} className="site-cta inline-flex min-h-16 items-center rounded-full px-10 text-xl font-bold">Verificar el resultado</Link>
            ) : key !== 'canceled' && (
              <>
                <p>
                  {state.drawDate && <strong>{key === 'pending_result' || key === 'paused' ? 'Estaba programado para el' : 'Se sortea el'} {formatDateTime(state.drawDate)} (hora de Ecuador)</strong>}
                  {state.ticketCount !== null && <span>{state.ticketCount === 1 ? '1 boleto participa' : `${plural(state.ticketCount, 'boleto')} participan`}</span>}
                </p>
                {streamUrl && (
                  <a href={streamUrl} target="_blank" rel="noopener noreferrer" className="site-cta inline-flex min-h-13 items-center gap-2 rounded-full px-7 font-bold">
                    Ver la transmisión <ExternalLink className="size-5" aria-hidden />
                  </a>
                )}
                <noscript><p>Recarga la página para ver la hora y el resultado al día.</p></noscript>
              </>
            )}
          </div>
        </div>
        {/* Los avisos solo cambian de texto cuando cambia el estado: consultar otra vez no los repite */}
        <p className="sr-only" aria-live="polite">{drawn ? announceWinners(state.winners) : `${view.headline}. ${view.detail ?? ''}`}</p>
        <p className="sr-only" aria-live="polite">{reconnecting && !over ? 'Perdimos la conexión. Estamos intentando recuperarla.' : ''}</p>
      </Scene>

      {key !== 'canceled' && (state.commitment || !over) && (
        <Scene color={stopped ? 'paper' : 'sky'}>
          <div className={`${SCENE_WRAP} live-proof`}>
            {state.commitment ? (
              <>
                <h2>Compromiso publicado al cierre</h2>
                <div>
                  <p className="live-hash">{state.commitment}</p>
                  <p className="mt-6 max-w-2xl text-lg leading-relaxed">
                    {drawn
                      ? 'Es la huella de la semilla que decidió el resultado. La semilla ya está publicada: puedes comprobar que no cambió.'
                      : 'Es la huella de la semilla que decide el resultado. Guárdala: al revelarse la semilla, podrás comprobar que no cambió.'}
                  </p>
                  {!drawn && <Link href={`/resultados/${raffleId}`} className="mt-4 inline-flex min-h-11 items-center font-bold underline underline-offset-4">Ver la lista de boletos que participan</Link>}
                </div>
              </>
            ) : (
              <>
                <h2>El resultado sale de un cálculo</h2>
                <p className="max-w-2xl text-lg leading-relaxed">Al cerrar publicaremos aquí la huella de una semilla secreta, junto con la lista de boletos. A la hora del sorteo se revela la semilla y el ganador se calcula con esos datos. Podrás repetir el cálculo en tu navegador.</p>
              </>
            )}
          </div>
        </Scene>
      )}
    </>
  );
}

/** Lo que dice la pantalla mientras no hay ganadores. `left` solo existe cuando hay una hora que esperar. */
function describe(state: LiveState, now: number): { headline: string; detail: string | null; left: number | null } {
  const { key, label } = livePublicState(state, now);
  switch (key) {
    case 'canceled':
      return { headline: 'Sorteo cancelado', detail: 'Este sorteo no se realizará. Devolvemos el dinero de todos los boletos pagados.', left: null };
    case 'drawn':
    case 'completed':
      return { headline: label, detail: null, left: null };
    case 'paused':
      return { headline: label, detail: 'Estamos revisando este sorteo antes de continuar. Cuando se reanude, aquí verás la hora actualizada.', left: null };
    case 'pending_result':
      return { headline: label, detail: 'Llegó la hora y el resultado todavía no está publicado. Aparecerá aquí sin que recargues la página.', left: null };
  }
  const detail = key === 'verifying' ? 'Verificando los últimos pagos. Si la revisión tarda más de lo previsto, la hora del sorteo puede cambiar. Aquí verás la hora actualizada.' : null;
  if (!state.drawDate) return { headline: 'Fecha del sorteo por definir', detail, left: null };
  return { headline: `El sorteo es el ${formatDateTime(state.drawDate)}`, detail, left: new Date(state.drawDate).getTime() - now };
}

/** Solo las unidades que quedan: al acercarse la hora hay menos cifras y son más grandes */
function Countdown({ left }: { left: number }) {
  const seconds = Math.ceil(left / 1000);
  const parts = [
    { one: 'día', many: 'días', value: Math.floor(seconds / 86_400) },
    { one: 'hora', many: 'horas', value: Math.floor(seconds / 3600) % 24 },
    { one: 'minuto', many: 'minutos', value: Math.floor(seconds / 60) % 60 },
    { one: 'segundo', many: 'segundos', value: seconds % 60 },
  ];
  const first = Math.min(2, parts.findIndex((part) => part.value > 0));
  const shown = parts.slice(first);
  return (
    <div role="timer" aria-label="Tiempo que falta para el sorteo" className="live-clock" data-units={shown.length}>
      {shown.map(({ one, many, value }) => {
        const digits = String(value).padStart(2, '0');
        return (
          <p key={many} className="live-unit">
            <span className="ticket-number" style={{ '--length': digits.length } as CSSProperties}>{digits}</span>{' '}
            <span>{value === 1 ? one : many}</span>
          </p>
        );
      })}
    </div>
  );
}

function Winners({ winners }: { winners: LiveState['winners'] }) {
  if (winners.length === 0) {
    return (
      <>
        <BigTitle className="live-headline">Desierto</BigTitle>
        <p className="live-detail">Los premios de este sorteo quedaron desiertos.</p>
      </>
    );
  }
  return (
    <>
      <h2 className="live-lead">{winners.length === 1 ? 'Boleto ganador' : 'Boletos ganadores'}</h2>
      <ul className="winner-tickets" data-single={winners.length === 1 ? '' : undefined}>
        {winners.map((winner, index) => (
          <li key={`${winner.position}-${winner.ticket}`} style={{ '--order': index } as CSSProperties}>
            <WinnerTicket ticket={winner.ticket} name={winner.name} label={winners.length > 1 ? `${winner.position}.º lugar` : undefined} />
          </li>
        ))}
      </ul>
    </>
  );
}

function announceWinners(winners: LiveState['winners']): string {
  if (winners.length === 0) return 'Los premios de este sorteo quedaron desiertos.';
  if (winners.length === 1) return `Boleto ganador: ${winners[0].ticket}, ${winners[0].name}`;
  return winners.map((winner) => `${winner.position}.º lugar: boleto ${winner.ticket}, ${winner.name}`).join('; ');
}
