'use client';

import { useEffect, useRef, useState } from 'react';
import type { RafflePhoto } from '../../lib/raffle/photos';
import type { SceneColor } from '../../lib/site/scene-colors';
import { PrizeImage } from '../raffles/prize-image';
import { BigTitle } from '../site/big-title';
import { Scene } from '../site/scene';

/** «De cerca»: una pantalla por foto adicional, cada una con su color. Sin texto corto, la foto va sola, y si no carga se quita. */
export function CloseUps({ photos, colors }: { photos: RafflePhoto[]; colors: SceneColor[] }) {
  const [failed, setFailed] = useState<string[]>([]);
  const [near, setNear] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  // Al abrir la página no compiten con la foto principal: esperan a que la persona empiece a bajar y la escena esté cerca (`data-near`)
  useEffect(() => {
    const scene = list.current;
    if (!scene) return;
    const watcher = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      watcher.disconnect();
      // Mientras espera su turno, una foto está recortada entera y el navegador no la descargaría hasta mostrarla
      scene.querySelectorAll('img').forEach((image) => { image.loading = 'eager'; });
      setNear(true);
    }, { rootMargin: '100% 0px' });
    const start = () => watcher.observe(scene);
    if (window.scrollY > 0) start();
    else window.addEventListener('scroll', start, { once: true, passive: true });
    return () => {
      window.removeEventListener('scroll', start);
      watcher.disconnect();
    };
  }, []);

  if (photos.length === 0) return null;
  const shown = photos.filter((photo) => photo.caption || !failed.includes(photo.url));
  return (
    // Con una sola foto no hay nada que cambiar: la pantalla no se queda quieta. Si otra falla después, lo resuelve el CSS (`.close-ups`).
    <Scene color={colors[0]} pin={photos.length > 1 ? 2 : undefined} className="close-ups">
      <div ref={list} data-near={near ? '' : undefined}>
        {shown.map((photo, index) => (
          <figure key={photo.url} data-step data-color={colors[index]} className="close-up" data-alone={photo.caption ? undefined : ''}>
            <div className="close-up-photo" data-transparent={photo.transparent ? '' : undefined}>
              <PrizeImage url={photo.url} width={photo.width} height={photo.height} alt={photo.caption ? '' : `Otra foto del premio, ${index + 2}`} sizes={photo.caption ? '(max-aspect-ratio: 1/1) 130vw, 65vw' : '(max-aspect-ratio: 1/1) 130vw, 95vw'} onFail={() => setFailed((urls) => [...urls, photo.url])} />
            </div>
            {photo.caption && <figcaption><BigTitle as="p">{photo.caption}</BigTitle></figcaption>}
          </figure>
        ))}
      </div>
    </Scene>
  );
}
