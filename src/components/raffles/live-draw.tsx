'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CirclePause, CircleX, ExternalLink, Fingerprint, SearchCheck, Trophy, WifiOff } from 'lucide-react';
import { formatDateTime } from '../../lib/raffle/labels';
import { isLiveOver, pollInterval, type LiveState } from '../../lib/raffle/live';
import { ButtonLink, Card, Notice } from '../ui/kit';

type Props = { raffleId: string; initial: LiveState; streamUrl: string | null };

const STEP_MS = 60;
const STEPS_PER_DIGIT = 5;
const MAX_REVEAL_MS = 20_000;

/** Cuenta regresiva y resultado del sorteo. La animación solo presenta un resultado ya guardado. */
export function LiveDraw({ raffleId, initial, streamUrl }: Props) {
  const [state, setState] = useState(initial);
  const [reconnecting, setReconnecting] = useState(false);
  // Se usa la hora del servidor: el reloj del dispositivo puede estar mal
  const [now, setNow] = useState(() => new Date(initial.serverNow).getTime());
  const offset = useRef(0);
  const latest = useRef(initial);
  // Quien llega después del sorteo ve el resultado directamente
  const [animate, setAnimate] = useState(false);
  const over = isLiveOver(state.status);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch(`/api/sorteos/${raffleId}/estado`, { cache: 'no-store' });
      if (!response.ok) throw new Error(String(response.status));
      const next = (await response.json()) as LiveState;
      offset.current = new Date(next.serverNow).getTime() - Date.now();
      if (!isLiveOver(latest.current.status) && isLiveOver(next.status)) {
        setAnimate(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      }
      latest.current = next;
      setState(next);
      setReconnecting(false);
    } catch {
      setReconnecting(true);
    }
  }, [raffleId]);

  useEffect(() => {
    if (over) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    const loop = async () => {
      clearTimeout(timer);
      if (document.hidden) return;
      await refresh();
      const { status, drawDate, paused } = latest.current;
      if (stopped || isLiveOver(status)) return;
      const left = drawDate && !paused ? new Date(drawDate).getTime() - (Date.now() + offset.current) : Infinity;
      clearTimeout(timer);
      timer = setTimeout(loop, pollInterval(left));
    };
    const onVisibility = () => void loop();

    void loop();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [over, refresh]);

  useEffect(() => {
    if (over) return;
    const timer = setInterval(() => setNow(Date.now() + offset.current), 1000);
    return () => clearInterval(timer);
  }, [over]);

  const left = state.drawDate ? new Date(state.drawDate).getTime() - now : null;

  return (
    <div className="space-y-6">
      {reconnecting && !over && <Notice tone="warning" icon={WifiOff} title="Reconectando">Perdimos la conexión por un momento. El sorteo sigue su curso y el resultado aparecerá aquí.</Notice>}

      {state.status === 'canceled' ? (
        <Notice tone="danger" icon={CircleX} title="Sorteo cancelado">Este sorteo no se realizará. Devolvemos el dinero de todos los boletos pagados.</Notice>
      ) : over ? (
        <Winners winners={state.winners} animate={animate} raffleId={raffleId} />
      ) : (
        <>
          {state.paused && <Notice tone="warning" icon={CirclePause} title="Sorteo en pausa">Estamos revisando este sorteo antes de continuar.</Notice>}
          {state.status === 'verifying' && !state.paused && (
            <Notice tone="warning" icon={SearchCheck} title="Verificando los últimos pagos">Si la revisión tarda más de lo previsto, la hora del sorteo puede cambiar. Aquí verás la hora actualizada.</Notice>
          )}
          <Card className="p-6 text-center sm:p-10">
            {left === null ? (
              <p className="text-lg font-semibold">Fecha del sorteo por definir</p>
            ) : left > 0 ? (
              <Countdown left={left} />
            ) : (
              <p className="font-display text-3xl font-extrabold sm:text-4xl">{state.paused ? 'En espera' : 'Realizando el sorteo…'}</p>
            )}
            <p className="mt-4 text-sm text-[color:var(--muted-foreground)]">
              Sorteo: {formatDateTime(state.drawDate)} (hora de Ecuador)
              {state.ticketCount !== null && ` · ${state.ticketCount} ${state.ticketCount === 1 ? 'boleto participa' : 'boletos participan'}`}
            </p>
            {streamUrl && (
              <ButtonLink href={streamUrl} target="_blank" rel="noopener noreferrer" variant="secondary" className="mt-6">
                Ver la transmisión <ExternalLink aria-hidden />
              </ButtonLink>
            )}
          </Card>
        </>
      )}

      {state.commitment && (
        <Card className="space-y-2 p-5">
          <h2 className="flex items-center gap-2 font-bold"><Fingerprint className="size-5 text-[color:var(--accent)]" aria-hidden /> Compromiso publicado al cierre</h2>
          <p className="break-all font-mono text-xs">{state.commitment}</p>
          <p className="text-sm text-[color:var(--muted-foreground)]">Es la huella de la semilla que decide el resultado. Guárdala: al revelarse la semilla, podrás comprobar que no cambió.</p>
        </Card>
      )}
    </div>
  );
}

function Countdown({ left }: { left: number }) {
  const seconds = Math.ceil(left / 1000);
  const parts = [
    { label: 'días', value: Math.floor(seconds / 86_400) },
    { label: 'horas', value: Math.floor(seconds / 3600) % 24 },
    { label: 'minutos', value: Math.floor(seconds / 60) % 60 },
    { label: 'segundos', value: seconds % 60 },
  ];
  return (
    <div role="timer" aria-label="Tiempo que falta para el sorteo" className="mx-auto grid max-w-xl grid-cols-4 gap-2 sm:gap-4">
      {parts.map((part) => (
        <div key={part.label}>
          <p className="font-display text-4xl font-extrabold tabular-nums sm:text-6xl">{String(part.value).padStart(2, '0')}</p>
          <p className="text-xs text-[color:var(--muted-foreground)] sm:text-sm">{part.label}</p>
        </div>
      ))}
    </div>
  );
}

function Winners({ winners, animate, raffleId }: { winners: LiveState['winners']; animate: boolean; raffleId: string }) {
  const digits = winners.reduce((sum, winner) => sum + winner.ticket.length, 0);
  const total = digits * STEPS_PER_DIGIT;
  const [step, setStep] = useState(animate ? 0 : total);

  useEffect(() => {
    if (!animate) return;
    // Con muchos ganadores avanza más rápido para no alargar la espera
    const stride = Math.max(1, Math.ceil((total * STEP_MS) / MAX_REVEAL_MS));
    const timer = setInterval(() => setStep((current) => Math.min(total, current + stride)), STEP_MS);
    return () => clearInterval(timer);
  }, [animate, total]);

  const done = step >= total;
  const fixed = Math.floor(step / STEPS_PER_DIGIT);

  return (
    <section className="space-y-4">
      <h2 className="text-2xl font-extrabold">{winners.length === 1 ? 'Boleto ganador' : 'Boletos ganadores'}</h2>
      {winners.length === 0 && <p>Los premios de este sorteo quedaron desiertos.</p>}
      <ul className="space-y-3" aria-hidden={!done}>
        {winners.map((winner, index) => {
          const before = winners.slice(0, index).reduce((sum, item) => sum + item.ticket.length, 0);
          const revealed = done || fixed >= before + winner.ticket.length;
          return (
            <li key={winner.position}>
              <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
                <span className="flex items-center gap-3 font-semibold">
                  <Trophy className="size-6 text-[color:var(--accent)]" aria-hidden /> {winner.position}° lugar{revealed && ` · ${winner.name}`}
                </span>
                <span className="font-mono text-3xl font-bold tabular-nums tracking-widest sm:text-4xl">
                  {winner.ticket.split('').map((digit, position) => (
                    <span key={position} className={done || fixed > before + position ? '' : 'opacity-40'}>
                      {done || fixed > before + position ? digit : (step * 7 + position * 3 + index) % 10}
                    </span>
                  ))}
                </span>
              </Card>
            </li>
          );
        })}
      </ul>
      <p className="sr-only" aria-live="polite">
        {done && winners.map((winner) => `${winner.position}° lugar: boleto ${winner.ticket}, ${winner.name}.`).join(' ')}
      </p>
      {done && <ButtonLink href={`/resultados/${raffleId}`} size="lg">Verificar el resultado</ButtonLink>}
    </section>
  );
}
