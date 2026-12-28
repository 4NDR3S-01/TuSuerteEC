'use client';

import { useLayoutEffect } from 'react';
import { usePathname } from 'next/navigation';

/**
 * Al volver atrás o recargar, el navegador recuerda una posición medida con los tramos quietos ya abiertos,
 * que no existe mientras la página está apilada. Se guarda por cada visita del historial y se recupera al poner en
 * marcha el movimiento. En navegadores sin Navigation API queda la posición que elija el navegador.
 */
type WithNavigation = Window & { navigation?: EventTarget & { currentEntry: { key: string } | null } };

const navigation = () => (window as WithNavigation).navigation;
const visitKey = () => navigation()?.currentEntry?.key;

function savedPlace(visit: string | undefined): number | null {
  try {
    const saved = visit ? window.sessionStorage.getItem(`lugar:${visit}`) : null;
    return saved === null ? null : Number(saved);
  } catch {
    return null;
  }
}

function savePlace(visit: string | undefined) {
  try {
    if (visit) window.sessionStorage.setItem(`lugar:${visit}`, String(Math.round(window.scrollY)));
  } catch {
    // Sin almacenamiento, el navegador decide a dónde volver
  }
}

/**
 * Da movimiento al sitio público a partir de los atributos `data-*` del HTML del servidor (ver effects.ts).
 * Va antes de <main>: así, al navegar, deshace sus cambios antes de que React retire la página anterior.
 */
export function MotionRoot() {
  const pathname = usePathname();

  useLayoutEffect(() => {
    const site = document.querySelector<HTMLElement>('.site');
    if (!site) return;
    const allowed = window.matchMedia('(prefers-reduced-motion: no-preference)');
    const touch = window.matchMedia('(pointer: coarse)');
    let alive = true;
    let stop: ((leaving?: boolean) => void) | null = null;
    let timer = 0;
    let visit = visitKey();
    let place = savedPlace(visit);
    let size = { width: window.innerWidth, height: window.innerHeight };

    const start = async () => {
      let effects: typeof import('./effects');
      try {
        effects = await import('./effects');
      } catch {
        // Sin las librerías la página queda apilada y completa
        site.dataset.stacked = '';
        return;
      }
      if (!alive || stop || !allowed.matches) return;
      try {
        delete site.dataset.stacked;
        stop = effects.startMotion(site, { place, restart: apply });
        place = null;
      } catch (error) {
        site.dataset.stacked = '';
        console.error('No se pudo iniciar el movimiento de la página', error);
      }
    };
    const halt = () => {
      stop?.();
      stop = null;
    };
    const apply = () => {
      halt();
      if (allowed.matches) void start();
    };
    // Al girar o cambiar el tamaño se mide todo otra vez. En el celular, la barra del navegador que aparece y desaparece no cuenta; la pantalla dividida sí.
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const { innerWidth: width, innerHeight: height } = window;
        const split = Math.abs(height - size.height) > size.height * 0.25;
        if (width === size.width && height !== size.height && touch.matches && !split) return;
        const changed = width !== size.width || height !== size.height;
        size = { width, height };
        if (changed) apply();
      }, 180);
    };

    const onPageHide = () => { if (stop) savePlace(visit); };
    // Un enlace interno abre otra visita dentro de la misma página
    const onVisit = () => { if (window.location.pathname === pathname) visit = visitKey(); };

    apply();
    allowed.addEventListener('change', apply);
    window.addEventListener('resize', onResize);
    window.addEventListener('beforeprint', halt);
    window.addEventListener('afterprint', apply);
    window.addEventListener('pagehide', onPageHide);
    navigation()?.addEventListener('currententrychange', onVisit);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      allowed.removeEventListener('change', apply);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('beforeprint', halt);
      window.removeEventListener('afterprint', apply);
      window.removeEventListener('pagehide', onPageHide);
      navigation()?.removeEventListener('currententrychange', onVisit);
      onPageHide();
      stop?.(true);
    };
  }, [pathname]);

  return null;
}
