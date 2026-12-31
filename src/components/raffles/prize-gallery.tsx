'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { RafflePhoto } from '../../lib/raffle/photos';
import { PrizeImage } from './prize-image';

/** Las fotos antiguas no guardan sus medidas */
const ratio = ({ width, height }: RafflePhoto) => (width && height ? width / height : 1.5);

/**
 * Todas las fotos del premio, enteras. Es una fila que se desliza con el dedo; los botones, las flechas del teclado
 * y las miniaturas solo la mueven. Una foto que no carga sale de la fila.
 */
export function PrizeGallery({ photos, title }: { photos: RafflePhoto[]; title: string }) {
  const [failed, setFailed] = useState<string[]>([]);
  const [current, setCurrent] = useState(0);
  // A dónde va la fila mientras se desliza sola: lo siguiente que se pulse cuenta desde ahí
  const target = useRef<number | null>(null);
  const strip = useRef<HTMLUListElement>(null);
  const shown = photos.filter((photo) => !failed.includes(photo.url));
  const last = shown.length - 1;

  // La foto que ocupa la fila es la actual, la mueva quien la mueva
  useEffect(() => {
    const row = strip.current;
    if (!row) return;
    const watch = new IntersectionObserver((entries) => {
      const visible = entries.find((entry) => entry.isIntersecting);
      if (!visible) return;
      const index = Array.from(row.children).indexOf(visible.target);
      setCurrent(index);
      if (index === target.current) target.current = null;
    }, { root: row, threshold: 0.6 });
    Array.from(row.children).forEach((slide) => watch.observe(slide));
    return () => watch.disconnect();
  }, [shown.length]);

  // Al salir una foto anterior, la que se estaba viendo sigue en su lugar
  const viewing = useRef<string | undefined>(undefined);
  useEffect(() => { viewing.current = shown[current]?.url; });
  useLayoutEffect(() => {
    target.current = null;
    const index = shown.findIndex((photo) => photo.url === viewing.current);
    const slide = strip.current?.children[index] as HTMLElement | undefined;
    if (slide) strip.current?.scrollTo({ left: slide.offsetLeft, behavior: 'instant' });
    // Solo importa que cambie la cantidad de fotos
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown.length]);

  if (shown.length === 0) return null;
  // La fila mide lo que pide la foto más alta
  const tallest = Math.min(...shown.map(ratio));

  const goTo = (index: number) => {
    const next = Math.max(0, Math.min(last, index));
    const slide = strip.current?.children[next] as HTMLElement | undefined;
    target.current = next;
    if (slide) strip.current?.scrollTo({ left: slide.offsetLeft });
  };
  const move = (step: number) => goTo((target.current ?? current) + step);
  // La mano manda: al deslizar, la cuenta vuelve a la foto que se ve
  const release = () => { target.current = null; };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    move(step);
  };
  const fail = (url: string) => setFailed((urls) => (urls.includes(url) ? urls : [...urls, url]));

  return (
    <section className="gallery" aria-label="Fotos del premio" style={{ '--tallest': tallest } as CSSProperties} onKeyDown={last > 0 ? onKeyDown : undefined}>
      <ul ref={strip} className="gallery-strip" onPointerDown={release} onWheel={release} tabIndex={last > 0 ? 0 : undefined} aria-label={last > 0 ? 'Desliza o usa las flechas para cambiar de foto' : undefined}>
        {shown.map((photo, index) => (
          <li key={photo.url}>
            <figure>
              <div className="gallery-photo" data-transparent={photo.transparent ? '' : undefined} style={{ '--ratio': ratio(photo) } as CSSProperties}>
                <PrizeImage url={photo.url} width={photo.width} height={photo.height} alt={photo.caption ? '' : shown.length > 1 ? `${title}, foto ${index + 1}` : title} sizes="(max-width: 1023px) 100vw, 65vw" onFail={() => fail(photo.url)} />
              </div>
              {photo.caption && <figcaption>{photo.caption}</figcaption>}
            </figure>
          </li>
        ))}
      </ul>
      {last > 0 && (
        <div className="gallery-controls">
          <p className="gallery-count" aria-live="polite">Foto {current + 1} de {shown.length}</p>
          <button type="button" className="gallery-arrow" aria-label="Foto anterior" aria-disabled={current === 0} onClick={() => move(-1)}><ArrowLeft aria-hidden /></button>
          <button type="button" className="gallery-arrow" aria-label="Foto siguiente" aria-disabled={current === last} onClick={() => move(1)}><ArrowRight aria-hidden /></button>
          <ul className="gallery-thumbs">
            {shown.map((photo, index) => (
              <li key={photo.url}>
                <button type="button" aria-label={`Ver foto ${index + 1}${photo.caption ? `: ${photo.caption}` : ''}`} aria-current={index === current ? 'true' : undefined} onClick={() => goTo(index)}>
                  <PrizeImage url={photo.url} alt="" sizes="6rem" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
