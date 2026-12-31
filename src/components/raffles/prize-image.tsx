'use client';

import { useEffect, useRef, useState } from 'react';
import { START_WIDTH, imageSrc, imageSrcSet } from '../../lib/image-url';

/** Dónde empieza liviana una foto con `startLight`. Sin JavaScript nada la cambiaría después: ahí llega nítida desde el principio. */
const LIGHT_MEDIA = '(max-aspect-ratio: 1/1) and (scripting: enabled)';

type Props = {
  url: string;
  alt: string;
  sizes: string;
  /** En el celular empieza con un archivo liviano, sea cual sea la pantalla. Cuando la persona empieza a moverse, llega el de `sizes` y toma su lugar. */
  startLight?: boolean;
  width?: number | null;
  height?: number | null;
  priority?: boolean;
  className?: string;
  onFail?: () => void;
};

/** Foto de un premio en varios tamaños. Si no carga, se oculta y deja ver el fondo que tenga detrás. */
export function PrizeImage({ url, alt, sizes, startLight = false, width, height, priority = false, className, onFail }: Props) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  // Se recuerda la dirección y no solo un sí: si la foto cambia, la nueva empieza de cero
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [sharpUrl, setSharpUrl] = useState<string | null>(null);
  const ref = useRef<HTMLImageElement>(null);

  // Lo que ocurrió antes de que React tomara el control no dispara onLoad ni onError
  useEffect(() => {
    const image = ref.current;
    if (!image?.complete) return;
    if (image.naturalWidth === 0) setFailedUrl(url);
    else setLoadedUrl(url);
  }, [url]);

  const failed = failedUrl === url;
  useEffect(() => {
    if (failed) onFail?.();
    // Solo importa el momento en que falla, no que cambie la función
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failed]);

  // Las fotos que no son archivos propios (antiguas o externas) se sirven tal cual
  const own = url.startsWith('/api/files/');
  const light = own && startLight && sharpUrl !== url;
  const loaded = loadedUrl === url;
  // Una foto que ya es chica no tiene otra más nítida
  const hasSharper = !width || width > START_WIDTH;

  // El archivo nítido se pide con el primer toque, tecla o desplazamiento: es cuando la foto va a crecer, y quien no baja no lo descarga.
  // Llega aparte: hasta tenerlo listo se sigue viendo el liviano, y si no llega, queda él.
  useEffect(() => {
    if (!light || !loaded || !hasSharper) return;
    if (!window.matchMedia(LIGHT_MEDIA).matches) {
      setSharpUrl(url);
      return;
    }
    const waiting = new AbortController();
    const sharpen = () => {
      if (waiting.signal.aborted) return;
      waiting.abort();
      const next = new Image();
      next.fetchPriority = 'high';
      next.sizes = sizes;
      next.srcset = imageSrcSet(url);
      next.decode().then(() => setSharpUrl(url), () => undefined);
    };
    if (window.scrollY > 0) sharpen();
    else for (const type of ['scroll', 'pointerdown', 'keydown']) window.addEventListener(type, sharpen, { passive: true, signal: waiting.signal });
    return () => waiting.abort();
  }, [light, loaded, hasSharper, sizes, url]);

  if (failed) return null;
  const image = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      src={own ? imageSrc(url, START_WIDTH) : url}
      srcSet={own ? imageSrcSet(url) : undefined}
      sizes={own ? sizes : undefined}
      alt={alt}
      width={width ?? undefined}
      height={height ?? undefined}
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : undefined}
      decoding="async"
      onLoad={() => setLoadedUrl(url)}
      onError={() => setFailedUrl(url)}
      className={className}
    />
  );
  if (!startLight) return image;
  return (
    <picture className="contents">
      {light && <source media={LIGHT_MEDIA} srcSet={imageSrc(url, START_WIDTH)} />}
      {image}
    </picture>
  );
}
