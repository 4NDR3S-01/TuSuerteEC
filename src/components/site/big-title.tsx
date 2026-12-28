import type { CSSProperties } from 'react';
import { titleScale, widestWord } from '../../lib/site/title-scale';

type BigTitleProps = {
  /** `p` para un texto corto que no abre una sección */
  as?: 'h1' | 'h2' | 'p';
  children: string;
  className?: string;
};

/**
 * Título gigante: se ajusta al ancho que ocupa y entra por líneas al llegar a él.
 * `--title-cap`, en el título o en un contenedor, le pone un tamaño máximo.
 */
export function BigTitle({ as: Tag = 'h2', children, className = '' }: BigTitleProps) {
  const measures = { '--word': widestWord(children).toFixed(2), '--length': children.trim().length } as CSSProperties;
  return (
    <Tag className={`big-title ${className}`}>
      <span data-scale={titleScale(children)} data-reveal="lines" style={measures}>{children}</span>
    </Tag>
  );
}
