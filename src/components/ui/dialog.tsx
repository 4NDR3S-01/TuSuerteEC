'use client';

import { useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Loader2, X } from 'lucide-react';
import { Button } from './kit';
import { cn } from '../../lib/utils';

type ModalProps = {
  title: string;
  description?: ReactNode;
  onClose: () => void;
  /** Mientras guarda no se cierra */
  busy?: boolean;
  /** Lateral, para formularios de más de cinco campos */
  side?: boolean;
  /** Preguntar antes de perder lo escrito. Se apaga cuando lo escrito ya quedó guardado. */
  guard?: boolean;
  children: ReactNode | ((close: () => void) => ReactNode);
};

/**
 * Ventana sobre `<dialog>`: retiene el foco, se cierra con Escape y lo devuelve al salir.
 * Escape, clic fuera, ✕ y «Volver» pasan por la misma pregunta si hay algo escrito.
 */
export function Modal({ title, description, onClose, busy = false, side = false, guard = true, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const edited = useRef(false);
  const [asking, setAsking] = useState(false);
  const titleId = useId();

  // Se cierra antes de salir de la página: solo así el navegador devuelve el foco
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
      // El primer campo; si no hay, «Volver». Nunca el botón que confirma ni la ✕
      dialog.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea, [data-back]')?.focus();
    }
    return () => dialog?.close();
  }, []);

  const close = () => {
    if (busy) return;
    if (guard && edited.current) setAsking(true);
    else onClose();
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onInput={() => { edited.current = true; }}
      onCancel={(event) => {
        // El selector de archivos también emite `cancel` y sube hasta aquí
        if (event.target !== ref.current) return;
        event.preventDefault();
        close();
      }}
      onMouseDown={(event) => event.target === ref.current && close()}
      className={cn(
        'overflow-y-auto overscroll-contain bg-[color:var(--background)] p-0 text-[color:var(--foreground)] shadow-2xl backdrop:bg-black/50',
        side ? 'my-0 ml-auto mr-0 h-dvh max-h-none w-full max-w-lg' : 'm-auto max-h-[92dvh] w-[calc(100%-2rem)] max-w-lg rounded-2xl',
      )}
    >
      <div className="space-y-4 p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-bold [overflow-wrap:anywhere]">{title}</h2>
            {description && <p className="text-sm text-[color:var(--muted-foreground)]">{description}</p>}
          </div>
          <button type="button" onClick={close} disabled={busy} aria-label="Cerrar" className="-mr-3 -mt-2 flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-[color:var(--muted)]"><X className="size-5" aria-hidden /></button>
        </div>
        {asking && (
          <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-[color:var(--warning)]/40 bg-[color:var(--warning-soft)] p-4">
            <p className="mr-auto text-sm font-semibold">Perderás lo que escribiste.</p>
            <Button variant="secondary" onClick={onClose}>Descartar</Button>
            <Button autoFocus onClick={() => setAsking(false)}>Seguir editando</Button>
          </div>
        )}
        {typeof children === 'function' ? children(close) : children}
      </div>
    </dialog>
  );
}

type DialogProps = Omit<ModalProps, 'children'> & {
  onSubmit: () => void | Promise<void>;
  /** Verbo y objeto: «Cancelar el sorteo» */
  cta: string;
  danger?: boolean;
  error?: string | null;
  /** Bloquea el botón principal sin estar guardando (por ejemplo, mientras sube una imagen) */
  blocked?: boolean;
  children?: ReactNode;
};

/** Confirmación o formulario corto. En las de peligro el foco empieza en «Volver». */
export function Dialog({ onSubmit, cta, danger = false, error, blocked = false, busy = false, children, ...modal }: DialogProps) {
  return (
    <Modal {...modal} busy={busy}>
      {(close) => (
        <form
          noValidate
          className="space-y-4"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            if (!busy && !blocked) void onSubmit();
          }}
        >
          {children}
          {error && <p role="alert" className="text-sm font-medium text-[color:var(--danger)]">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={close} disabled={busy} data-back>Volver</Button>
            <Button type="submit" variant={danger ? 'danger' : 'primary'} disabled={busy || blocked}>{busy && <Loader2 className="animate-spin" aria-hidden />} {cta}</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
