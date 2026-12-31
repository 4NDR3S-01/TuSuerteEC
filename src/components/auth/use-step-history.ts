'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

const savedStep = (): unknown => window.history.state?.registerStep;

/**
 * Los pasos de un formulario como visitas del historial: «Atrás» del navegador vuelve al paso anterior sin salir de la
 * página ni perder lo escrito. Cada paso n tiene detrás los pasos 0 a n-1. Al cambiar de paso, enfoca su título o el
 * campo pedido.
 */
export function useStepHistory(titleId: string) {
  const [{ step, direction }, setPlace] = useState<{ step: number; direction?: 'forward' | 'back' }>({ step: 0 });
  const current = useRef(0);
  const focusId = useRef<string | null>(null);
  // Volver tarda un instante: otro toque mientras tanto retrocedería dos veces y podría salir de la página
  const goingBack = useRef(false);

  const show = useCallback((next: number) => {
    const direction = next > current.current ? 'forward' : 'back';
    current.current = next;
    setPlace({ step: next, direction });
  }, []);

  useEffect(() => {
    // Al recargar en un paso avanzado, el formulario está vacío: se vuelve al primero
    const saved = savedStep();
    if (typeof saved === 'number' && saved > 0) window.history.go(-saved);
    else window.history.replaceState({ ...window.history.state, registerStep: 0 }, '');

    const onPopState = () => {
      goingBack.current = false;
      const next = savedStep();
      if (typeof next === 'number' && next !== current.current) show(next);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [show]);

  useEffect(() => {
    if (!direction) return;
    document.getElementById(focusId.current ?? titleId)?.focus();
    focusId.current = null;
  }, [step, direction, titleId]);

  /** Va a un paso y enfoca `field`, o el título del paso */
  const goTo = (next: number, field?: string) => {
    if (goingBack.current) return;
    if (next === current.current) {
      document.getElementById(field ?? titleId)?.focus();
      return;
    }
    focusId.current = field ?? null;
    if (next < current.current) {
      goingBack.current = true;
      window.history.go(next - current.current);
      return;
    }
    window.history.pushState({ ...window.history.state, registerStep: next }, '');
    show(next);
  };

  /** Deja el historial en la primera visita sin cambiar lo que se ve, para salir de la página */
  const rewind = () =>
    new Promise<void>((resolve) => {
      const steps = current.current;
      if (steps === 0) return resolve();
      current.current = 0;
      window.addEventListener('popstate', () => resolve(), { once: true });
      window.setTimeout(resolve, 1000);
      window.history.go(-steps);
    });

  return { step, direction, goTo, rewind };
}
