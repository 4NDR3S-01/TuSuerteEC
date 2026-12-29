'use client';

import { useEffect, useRef, useState } from 'react';
import { imageSrc, imageSrcSet } from '../../lib/image-url';

type Props = {
  url: string;
  alt: string;
  sizes: string;
  /** Tamaños para empezar con un archivo más liviano. Cuando ya se ve, llega el de `sizes` y toma su lugar. */
  startSizes?: string;
  width?: number | null;
  height?: number | null;
  priority?: boolean;
  className?: string;
  onFail?: () => void;
};

/** Foto de un premio en varios tamaños. Si no carga, se oculta y deja ver el fondo que tenga detrás. */
export function PrizeImage({ url, alt, sizes, startSizes, width, height, priority = false, className, onFail }: Props) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [sharp, setSharp] = useState(!startSizes);
  const ref = useRef<HTMLImageElement>(null);

  // Lo que ocurrió antes de que React tomara el control no dispara onLoad ni onError
  useEffect(() => {
    const image = ref.current;
    if (!image?.complete) return;
    if (image.naturalWidth === 0) setFailedUrl(url);
    else setLoaded(true);
  }, [url]);

  const failed = failedUrl === url;
  useEffect(() => {
    if (failed) onFail?.();
    // Solo importa el momento en que falla, no que cambie la función
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failed]);

  // Las fotos que no son archivos propios (antiguas o externas) se sirven tal cual
  const own = url.startsWith('/api/files/');

  // El archivo nítido se descarga aparte: hasta tenerlo listo se sigue viendo el liviano, y si no llega, queda él
  useEffect(() => {
    if (!own || !loaded || sharp) return;
    let alive = true;
    const next = new Image();
    next.fetchPriority = 'low';
    next.sizes = sizes;
    next.srcset = imageSrcSet(url);
    next.decode().then(() => { if (alive) setSharp(true); }, () => undefined);
    return () => { alive = false; };
  }, [own, loaded, sharp, sizes, url]);

  if (failed) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      src={own ? imageSrc(url, 960) : url}
      srcSet={own ? imageSrcSet(url) : undefined}
      sizes={own ? (sharp ? sizes : startSizes) : undefined}
      alt={alt}
      width={width ?? undefined}
      height={height ?? undefined}
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : undefined}
      decoding="async"
      onLoad={() => setLoaded(true)}
      onError={() => setFailedUrl(url)}
      className={className}
    />
  );
}
