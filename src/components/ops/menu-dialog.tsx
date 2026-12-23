'use client';

import { useLayoutEffect, useRef, type ReactNode } from 'react';

/** Menú lateral del celular. `<dialog>` retiene el foco, se cierra con Escape y lo devuelve al botón que lo abrió. */
export function MenuDialog({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  // Se cierra antes de salir de la página: solo así el navegador devuelve el foco
  useLayoutEffect(() => {
    const menu = ref.current;
    if (menu && !menu.open) menu.showModal();
    return () => menu?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="Menú"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => event.target === ref.current && onClose()}
      className="m-0 h-dvh max-h-none w-72 max-w-[85vw] border-r border-[color:var(--border)] bg-[color:var(--card)] p-0 text-[color:var(--foreground)] backdrop:bg-black/50 lg:hidden"
    >
      {children}
    </dialog>
  );
}
