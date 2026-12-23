'use client';

import { useId, useLayoutEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from './kit';

type Props = {
  title: string;
  onClose: () => void;
  onSubmit: () => void | Promise<void>;
  /** Verbo del botón principal */
  cta: string;
  busy?: boolean;
  danger?: boolean;
  error?: string | null;
  children?: ReactNode;
};

/** Ventana de confirmación. `<dialog>` retiene el foco, se cierra con Escape y devuelve el foco al salir. */
export function Dialog({ title, onClose, onSubmit, cta, busy = false, danger = false, error, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  // Se cierra antes de salir de la página: solo así el navegador devuelve el foco
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onMouseDown={(event) => event.target === ref.current && !busy && onClose()}
      className="m-auto max-h-[92dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl bg-[color:var(--background)] p-0 text-[color:var(--foreground)] shadow-2xl backdrop:bg-black/50"
    >
      <form
        className="space-y-4 p-6"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (!busy) void onSubmit();
        }}
      >
        <h2 id={titleId} className="text-lg font-bold">{title}</h2>
        {children}
        {error && <p role="alert" className="text-sm font-medium text-[color:var(--danger)]">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>Volver</Button>
          <Button type="submit" variant={danger ? 'danger' : 'primary'} disabled={busy}>{busy && <Loader2 className="animate-spin" aria-hidden />} {cta}</Button>
        </div>
      </form>
    </dialog>
  );
}
