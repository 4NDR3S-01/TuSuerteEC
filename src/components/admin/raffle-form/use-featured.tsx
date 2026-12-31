'use client';

import { useState, type ReactNode } from 'react';
import { quoted } from '../../../lib/raffle/featured-text';
import { Dialog } from '../../ui/dialog';
import type { SetField } from './fields';

type Featured = Array<{ id: string; title: string }>;

/**
 * Solo un sorteo es el destacado: antes de quitarle el lugar a otro se pregunta.
 * `dialog` se dibuja fuera del formulario, porque la ventana ya contiene uno.
 */
export function useFeatured(featured: Featured, set: SetField, when: string): { toggle: (on: boolean) => void; confirmed: string[]; ask: ((then: (ids: string[]) => void) => void) | null; dialog: ReactNode } {
  const [accepted, setAccepted] = useState(false);
  const [pending, setPending] = useState<{ then: (ids: string[]) => void } | null>(null);
  const ids = featured.map(({ id }) => id);
  const ask = featured.length > 0 && !accepted ? (then: (ids: string[]) => void) => setPending({ then }) : null;
  const one = featured.length === 1;

  return {
    ask,
    confirmed: accepted ? ids : [],
    toggle: (on) => (on && ask ? ask(() => set('is_trending', true)) : set('is_trending', on)),
    dialog: pending && (
      <Dialog
        title="Ya hay un sorteo destacado"
        cta="Reemplazar"
        onClose={() => setPending(null)}
        onSubmit={() => {
          setAccepted(true);
          setPending(null);
          pending.then(ids);
        }}
      >
        <p className="text-sm [overflow-wrap:anywhere]">Ahora {one ? 'es' : 'son'} {quoted(featured)}. En la portada solo puede haber uno.</p>
        <p className="text-sm text-[color:var(--muted-foreground)]">¿Quieres que este ocupe su lugar? El cambio se hará {when}. {one ? 'El otro sorteo sigue' : 'Los otros sorteos siguen'} a la venta con normalidad.</p>
      </Dialog>
    ),
  };
}
