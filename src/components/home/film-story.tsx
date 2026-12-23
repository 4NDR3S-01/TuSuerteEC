'use client';

import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { FILM, SCENES, colorsAt, copyAt, frameAt, loadOrder, progressAt, timeAt, type FilmTheme, type FilmView } from '../../lib/film';

/** La película se reproduce con JavaScript y sin preferencia por menos movimiento; site.css usa la misma condición */
const PLAYS = '(scripting: enabled) and (prefers-reduced-motion: no-preference)';
/** Pantallas anchas: el texto va a la izquierda y la película ocupa todo el fondo */
const WIDE = '(min-width: 900px) and (min-aspect-ratio: 1/1)';
const NEARBY = 10;

const frameUrl = (view: FilmView, index: number) => `${FILM.views[view].path}/${String(index).padStart(3, '0')}.webp`;

function Still({ time, className, eager = false }: { time: number; className: string; eager?: boolean }) {
  const { pc, movil } = FILM.views;
  return (
    <picture>
      <source media={WIDE} srcSet={frameUrl('pc', frameAt(time, pc.frames))} width={pc.width} height={pc.height} />
      <img src={frameUrl('movil', frameAt(time, movil.frames))} width={movil.width} height={movil.height} alt="" className={className} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : 'auto'} />
    </picture>
  );
}

/** Descarga la película y dibuja el cuadro pedido, o el más cercano que ya esté listo */
function createPlayer(canvas: HTMLCanvasElement, view: FilmView, onReady: () => void) {
  const { frames, width, height } = FILM.views[view];
  const context = canvas.getContext('2d');
  const blobs = new Map<number, Blob>();
  const bitmaps = new Map<number, ImageBitmap>();
  const decoding = new Set<number>();
  const abort = new AbortController();
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  const queue = saveData ? loadOrder(frames).slice(0, Math.ceil(frames / 5)) : loadOrder(frames);
  let shown = -1;
  canvas.width = width;
  canvas.height = height;

  const nearest = (indexes: Iterable<number>, target: number) => {
    let best = -1;
    for (const index of indexes) if (best < 0 || Math.abs(index - target) < Math.abs(best - target)) best = index;
    return best;
  };

  const decode = (index: number) => {
    const blob = blobs.get(index);
    if (!blob || bitmaps.has(index) || decoding.has(index) || decoding.size >= 4) return;
    decoding.add(index);
    createImageBitmap(blob)
      .then((bitmap) => {
        if (abort.signal.aborted) return bitmap.close();
        bitmaps.set(index, bitmap);
        onReady();
      })
      .catch(() => blobs.delete(index))
      .finally(() => decoding.delete(index));
  };

  const worker = async () => {
    for (let index = queue.shift(); index !== undefined && !abort.signal.aborted; index = queue.shift()) {
      try {
        const response = await fetch(frameUrl(view, index), { signal: abort.signal, priority: 'low' } as RequestInit);
        if (!response.ok) continue;
        blobs.set(index, await response.blob());
        onReady();
      } catch {
        // Un cuadro que no llega se reemplaza por el más cercano
      }
    }
  };
  for (let i = 0; i < 6; i += 1) void worker();

  return {
    draw(time: number) {
      const target = frameAt(time, frames);
      decode(nearest(blobs.keys(), target));
      for (let distance = 1; distance <= NEARBY; distance += 1) {
        decode(target + distance);
        decode(target - distance);
      }
      const best = nearest(bitmaps.keys(), target);
      for (const [index, bitmap] of bitmaps) {
        if (index === best || Math.abs(index - target) <= NEARBY + 4) continue;
        bitmap.close();
        bitmaps.delete(index);
      }
      if (best < 0 || best === shown || !context) return;
      context.clearRect(0, 0, width, height);
      context.drawImage(bitmaps.get(best), 0, 0);
      shown = best;
      canvas.dataset.frame = String(best);
    },
    destroy() {
      abort.abort();
      bitmaps.forEach((bitmap) => bitmap.close());
      bitmaps.clear();
      blobs.clear();
    },
  };
}

/** Color de cada escena cuando la película no se reproduce y las escenas van una debajo de otra */
const stillColors = (time: number) => {
  const [light, dark] = [colorsAt(time, 'light'), colorsAt(time, 'dark')];
  return { '--still': light.field, '--still-dark': dark.field, '--still-text': light.dark ? '#ffffff' : '#0d1b45', '--still-text-dark': dark.dark ? '#ffffff' : '#0d1b45' } as CSSProperties;
};

/**
 * Portada: una película que avanza con el desplazamiento. El texto dice todo lo que se ve, así que las imágenes son decorativas.
 * `panels` son los textos de las escenas, en orden.
 */
export function FilmStory({ panels, anchorId }: { panels: ReactNode[]; anchorId: string }) {
  const root = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const story = root.current;
    const canvas = canvasRef.current;
    const site = story?.closest<HTMLElement>('.site');
    const screen = story?.querySelector<HTMLElement>('.film-screen');
    if (!story || !canvas || !site || !screen) return;
    const plays = window.matchMedia(PLAYS);
    const wide = window.matchMedia(WIDE);
    const copies = Array.from(story.querySelectorAll<HTMLElement>('.film-panel'));
    let stop = () => {};

    const progress = () => {
      const { top, height } = story.getBoundingClientRect();
      return -top / Math.max(1, height - window.innerHeight);
    };
    const scrollToTime = (time: number) => {
      const range = story.offsetHeight - window.innerHeight;
      window.scrollTo({ top: story.getBoundingClientRect().top + window.scrollY + progressAt(time) * range, behavior: 'instant' });
    };

    const start = () => {
      stop();
      if (!plays.matches) return;
      let current = timeAt(progress());
      let last = 0;
      let frame = 0;
      const player = createPlayer(canvas, wide.matches ? 'pc' : 'movil', () => wake());

      const paint = (now: number) => {
        frame = 0;
        const target = timeAt(progress());
        const elapsed = last ? Math.min(64, now - last) : 16;
        current += (target - current) * (1 - Math.exp(-elapsed / 85));
        if (Math.abs(target - current) < 0.05) current = target;
        site.dataset.ready = '';
        const outside = story.getBoundingClientRect().bottom < 72;
        if (outside) {
          delete site.dataset.tone;
        } else {
          const theme: FilmTheme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
          const { field, next, cover, dark } = colorsAt(current, theme);
          site.dataset.tone = dark ? 'dark' : 'light';
          screen.style.setProperty('--now', field);
          screen.style.setProperty('--next', next);
          screen.style.setProperty('--cover', cover.toFixed(4));
        }
        copies.forEach((copy, index) => {
          const { opacity, shift } = copyAt(current, index);
          copy.style.opacity = String(opacity);
          copy.style.transform = shift ? `translate3d(0, ${(shift * 2.5).toFixed(2)}rem, 0)` : '';
          copy.style.pointerEvents = opacity > 0.5 ? '' : 'none';
        });
        player.draw(current);
        last = current === target ? 0 : now;
        if (last) wake();
      };
      const wake = () => { frame ||= requestAnimationFrame(paint); };
      // Con el teclado se llega a enlaces de escenas que no están a la vista: la película va hasta ellas
      const onFocus = (event: FocusEvent) => {
        const index = copies.findIndex((copy) => copy.contains(event.target as Node));
        if (index >= 0 && copyAt(timeAt(progress()), index).opacity < 1) scrollToTime(index === 0 ? 1 : SCENES[index].from + 2);
      };
      const themeWatch = new MutationObserver(wake);
      themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      window.addEventListener('scroll', wake, { passive: true });
      window.addEventListener('resize', wake);
      story.addEventListener('focusin', onFocus);
      wake();

      stop = () => {
        stop = () => {};
        cancelAnimationFrame(frame);
        frame = -1;
        player.destroy();
        themeWatch.disconnect();
        window.removeEventListener('scroll', wake);
        window.removeEventListener('resize', wake);
        story.removeEventListener('focusin', onFocus);
        copies.forEach((copy) => copy.removeAttribute('style'));
        screen.removeAttribute('style');
        delete site.dataset.tone;
        delete site.dataset.ready;
      };
    };

    start();
    plays.addEventListener('change', start);
    wide.addEventListener('change', start);
    return () => {
      plays.removeEventListener('change', start);
      wide.removeEventListener('change', start);
      stop();
    };
  }, []);

  return (
    <section ref={root} className="film">
      <div className="film-screen">
        <div className="film-picture" aria-hidden>
          <Still time={FILM.start} className="film-poster" eager />
          <canvas ref={canvasRef} />
        </div>
        {panels.map((panel, index) => (
          <div key={index} className="film-scene" style={stillColors(SCENES[index].still)}>
            <div className="film-panel">{panel}</div>
            {index > 0 && <div aria-hidden className="film-still"><Still time={SCENES[index].still} className="size-full object-cover" /></div>}
          </div>
        ))}
      </div>
      <span id={anchorId} className="film-anchor" />
    </section>
  );
}
