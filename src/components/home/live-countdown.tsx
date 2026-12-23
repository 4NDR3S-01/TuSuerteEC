"use client";

import { useEffect, useState } from "react";

const SECOND = 1000;
const MINUTE = SECOND * 60;
const HOUR = MINUTE * 60;
const DAY = HOUR * 24;
const pad = (value: number) => String(value).padStart(2, "0");

function formatDuration(ms: number) {
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / HOUR);
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  return days > 0 ? `${days}d ${pad(hours)}h ${pad(minutes)}m` : `${pad(hours)}:${pad(minutes)}:${pad(Math.floor((ms % MINUTE) / SECOND))}`;
}

/** Tiempo que falta para el evento; una hora después de empezar deja de mostrarse */
export function LiveCountdown({ event }: { event: { start_at: string } }) {
  // La hora se lee en el navegador: en el servidor daría otro valor
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    const update = () => setLeft(new Date(event.start_at).getTime() - Date.now());
    update();
    const interval = setInterval(update, SECOND);
    return () => clearInterval(interval);
  }, [event.start_at]);

  if (left === null || left < -HOUR) return null;
  return left <= 0 ? <span>En vivo ahora</span> : <span>Comienza en <strong className="ticket-number text-lg">{formatDuration(left)}</strong></span>;
}
