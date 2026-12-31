'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

type Section = { id: string; title: string };

/**
 * Índice del documento. En pantallas anchas acompaña al texto; en el celular es una barra que dice en qué
 * sección vas y se abre para saltar a otra. Son enlaces: sin JavaScript también funciona.
 */
export function LegalIndex({ sections }: Readonly<{ sections: ReadonlyArray<Section> }>) {
  const [current, setCurrent] = useState<string | null>(null);
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = Math.max(200, window.innerHeight * 0.35);
      const passed = sections.filter(({ id }) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) < line);
      setCurrent(passed.at(-1)?.id ?? null);
    };
    const onScroll = () => { frame ||= requestAnimationFrame(update); };
    const close = (event: Event) => {
      const details = menu.current;
      if (!details?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== 'Escape') return;
        details.open = false;
        details.querySelector('summary')?.focus();
      } else if (!details.contains(event.target as Node)) details.open = false;
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [sections]);

  const list = (onSelect?: () => void) => (
    <ol>
      {sections.map(({ id, title }) => (
        <li key={id}><a href={`#${id}`} aria-current={id === current ? 'location' : undefined} onClick={onSelect}>{title}</a></li>
      ))}
    </ol>
  );

  return (
    <>
      <nav aria-label="En este documento" className="legal-index legal-index-side">
        <p>En este documento</p>
        {list()}
      </nav>
      <nav aria-label="En este documento" className="legal-index legal-index-bar">
        <details ref={menu}>
          <summary><span>{sections.find(({ id }) => id === current)?.title ?? 'En este documento'}</span><ChevronDown aria-hidden /></summary>
          {list(() => { if (menu.current) menu.current.open = false; })}
        </details>
      </nav>
    </>
  );
}
