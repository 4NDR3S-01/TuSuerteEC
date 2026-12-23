'use client';

import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { Check, Clover } from 'lucide-react';

export type StoryTicket = { imageUrl: string | null; title: string; price: string | null; drawDate: string | null };

/** Número de muestra: el boleto lleva escrito que es un ejemplo */
const DIGITS = ['0', '0', '0', '4', '8', '2'];
/** Lista de muestra que rodea al boleto mientras se sortea; siempre la misma para que el servidor y el navegador coincidan */
const LIST = Array.from({ length: 88 }, (_, i) => String((i * 37 + 113) % 640 + (i === 0 ? 369 : 0)).padStart(6, '0'));
const EDGES = [-2, -1, 0, 1, 2];
const at = (i: number, digit?: string) => ({ '--i': i, '--digit': digit }) as CSSProperties;

function Edges() {
  return EDGES.map((z) => <span key={z} className="ticket-edge" style={{ transform: `translateZ(${z}px)` }} />);
}

/** El boleto en 3D. Es una ilustración: todo lo que muestra está también en el texto. */
function Ticket({ ticket, prizeIcon }: { ticket: StoryTicket; prizeIcon: ReactNode }) {
  return (
    <div className="ticket-view" aria-hidden>
      <div className="story-list ticket-number">{LIST.map((number, i) => <span key={i}>{number}</span>)}</div>
      <div className="story-prize">
        {ticket.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={ticket.imageUrl} alt="" />
        ) : prizeIcon}
      </div>
      <div className="story-receipt">
        <span className="flex size-[13cqw] items-center justify-center rounded-full bg-[#1746d1] text-white"><Check className="size-[8cqw]" strokeWidth={3} /></span>
        <span className="ticket-number text-[24cqw] leading-none">{ticket.price ?? '$4,99'}</span>
        <span className="text-[6.2cqw] leading-tight font-semibold">Transferencia realizada</span>
        <span className="mt-auto border-t-2 border-dashed border-current pt-[4cqw] text-[5.4cqw] leading-snug">Comprobante 0048213<br />Ejemplo</span>
      </div>
      <div className="ticket">
        <div className="ticket-part ticket-main">
          <Edges />
          <div className="ticket-face ticket-front">
            <span className="ticket-small flex items-center gap-[1.2cqw]"><Clover className="size-[4cqw]" strokeWidth={2.6} /> TuSuerte</span>
            <span className="ticket-title">{ticket.title}</span>
            <span className="ticket-small">
              {ticket.drawDate ? <>Se sortea el<br />{ticket.drawDate}</> : 'Boleto de participación'}
            </span>
            <span className="stamp stamp-paid">Pago verificado</span>
            <span className="stamp stamp-delivered">Premio entregado</span>
          </div>
          <div className="ticket-face ticket-back">
            <span className="ticket-small">Sale el boleto</span>
            <span className="ticket-number flex text-[19cqw] leading-none">
              {DIGITS.map((digit, i) => (
                <span key={i} className="reel" style={at(i, digit)}>
                  <span>{Array.from({ length: 10 }, (_, n) => <span key={n} className="block h-[1em]">{n}</span>)}</span>
                </span>
              ))}
            </span>
            <span className="ticket-small">El cálculo queda publicado para que cualquiera lo repita</span>
          </div>
        </div>
        <div className="ticket-part ticket-stub">
          <Edges />
          <div className="ticket-face ticket-front">
            <span className="ticket-small">Boleto n.º</span>
            <span className="ticket-digits ticket-number relative flex text-[8.3cqw] leading-none">
              <i>- - - - -</i>
              {DIGITS.map((digit, i) => <span key={i} style={at(i)}>{digit}</span>)}
            </span>
            <span className="ticket-small">{ticket.price ?? 'Con tu plan'}<br />Ejemplo</span>
          </div>
          <div className="ticket-face ticket-back" />
        </div>
      </div>
    </div>
  );
}

/** Cada panel de texto es una escena: al pasar por la pantalla cambia el boleto y el color de fondo. */
export function TicketStory({ ticket, prizeIcon, children }: { ticket: StoryTicket; prizeIcon: ReactNode; children: ReactNode }) {
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    const story = root.current;
    const site = story?.closest<HTMLElement>('.site');
    if (!story || !site) return;
    const panels = Array.from(story.querySelectorAll<HTMLElement>('.story-panel'));
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = window.innerHeight * 0.62;
      const tops = panels.map((panel) => panel.getBoundingClientRect());
      const scene = Math.max(0, tops.filter((rect) => rect.top < line).length - 1);
      const outside = story.getBoundingClientRect().bottom < 80;
      site.dataset.scene = outside ? 'fin' : String(scene);
      const rect = tops[scene];
      story.style.setProperty('--drift', String(Math.min(1, Math.max(0, (line - rect.top) / rect.height)).toFixed(3)));
    };
    const schedule = () => { frame ||= requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      delete site.dataset.scene;
    };
  }, []);

  return (
    <section ref={root} className="story">
      <div className="story-grid mx-auto w-full max-w-7xl px-4 sm:px-8">
        <div className="story-stage -mx-4 sm:-mx-8 lg:mx-0"><Ticket ticket={ticket} prizeIcon={prizeIcon} /></div>
        <div>{children}</div>
      </div>
    </section>
  );
}
