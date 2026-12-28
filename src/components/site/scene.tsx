import type { ReactNode } from 'react';
import type { SceneColor } from '../../lib/site/scene-colors';

/** Ancho y margen lateral del contenido de una escena */
export const SCENE_WRAP = 'mx-auto w-full max-w-7xl px-4 sm:px-8';

type SceneProps = {
  color: SceneColor;
  id?: string;
  className?: string;
  children: ReactNode;
  /** Cuántas pantallas de recorrido se queda quieta. Los hijos con `data-step` se turnan en ese tramo. */
  pin?: number;
};

/**
 * Escena de un solo color, de borde a borde. Los hijos ponen su propio ancho y margen lateral.
 * Con `pin`, lo que queda quieto es el contenedor interior: mide una pantalla y debe caber en ella.
 */
export function Scene({ color, id, className = '', children, pin }: SceneProps) {
  if (!pin) {
    return <section id={id} className={`scene ${className}`} data-color={color}>{children}</section>;
  }
  return (
    <section id={id} className="scene" data-color={color} data-pin={pin}>
      <div className={`scene-stage ${className}`}>{children}</div>
    </section>
  );
}
