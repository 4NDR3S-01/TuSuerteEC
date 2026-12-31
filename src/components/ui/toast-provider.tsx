'use client';

import { X } from 'lucide-react';
import { cn } from '../../lib/utils';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

type ToastType = 'info' | 'success' | 'error';

export type ToastOptions = {
  title?: string;
  description: string;
  type?: ToastType;
  duration?: number;
};

type ToastRecord = ToastOptions & {
  id: string;
  createdAt: number;
};

type ToastContextValue = {
  showToast: (options: ToastOptions) => string;
  dismissToast: (id: string) => void;
};

const DEFAULT_DURATION = 5000;
/** Avisos a la vez en computadora; en celular se ve solo el último */
const MAX_SHOWN = 3;

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

// Puente para mostrar avisos fuera de componentes con hooks (reemplaza a window.alert)
let externalShow: ((options: ToastOptions) => string) | null = null;

export function notifyError(description: string) {
  if (externalShow) externalShow({ type: 'error', description });
  else console.error(description);
}

export function notifySuccess(description: string) {
  externalShow?.({ type: 'success', description });
}

function generateId() {
  try {
    return crypto.randomUUID();
  } catch {
    return Math.random().toString(36).slice(2, 10);
  }
}

type ToastProviderProps = {
  children: ReactNode;
};

export function ToastProvider({ children }: ToastProviderProps) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const clearTimer = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const dismissToast = useCallback((id: string) => {
    clearTimer(id);
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, [clearTimer]);

  const showToast = useCallback(
    (options: ToastOptions) => {
      const id = generateId();
      const toast: ToastRecord = {
        id,
        createdAt: Date.now(),
        ...options,
      };

      // El mismo aviso repetido reemplaza al anterior
      setToasts((prev) => [...prev.filter((other) => other.description !== toast.description), toast].slice(-MAX_SHOWN));

      // Un error se queda hasta que la persona lo cierra
      const duration = options.duration ?? (options.type === 'error' ? Infinity : DEFAULT_DURATION);
      if (Number.isFinite(duration) && duration > 0) {
        const timer = setTimeout(() => dismissToast(id), duration);
        timers.current.set(id, timer);
      }

      return id;
    },
    [dismissToast],
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      showToast,
      dismissToast,
    }),
    [showToast, dismissToast],
  );

  useEffect(() => {
    externalShow = showToast;
    return () => {
      externalShow = null;
    };
  }, [showToast]);

  // En la capa superior del navegador: si no, una ventana abierta taparía el aviso. Solo se reabre si hay una,
  // porque un lector de pantalla no anuncia lo que cambia en una zona recién aparecida.
  const layer = useRef<HTMLDivElement>(null);
  const last = toasts.at(-1);
  useEffect(() => {
    const node = layer.current;
    if (!node?.showPopover) return;
    const shown = node.matches(':popover-open');
    if (shown && last && document.querySelector('dialog[open]')) node.hidePopover();
    if (!node.matches(':popover-open')) node.showPopover();
  }, [last]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div ref={layer} popover="manual" role="status" className="pointer-events-none fixed inset-x-4 bottom-20 top-auto m-0 mx-auto w-auto max-w-sm border-0 bg-transparent p-0 lg:bottom-6 lg:left-auto lg:right-6 lg:w-96">
        <div className="flex flex-col gap-3">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={cn(
                'toast-in pointer-events-auto flex items-start gap-2 rounded-xl border bg-[color:var(--card)] py-2 pl-4 pr-1 text-[color:var(--foreground)] shadow-lg max-lg:[&:not(:last-child)]:hidden',
                toast.type === 'error' ? 'border-[color:var(--danger)]' : toast.type === 'success' ? 'border-[color:var(--success)]' : 'border-[color:var(--border-strong)]',
              )}
            >
              <div className="min-w-0 flex-1 py-2 text-sm [overflow-wrap:anywhere]">
                {toast.title && <p className="font-semibold">{toast.title}</p>}
                <p className="font-medium">{toast.description}</p>
              </div>
              <button type="button" onClick={() => dismissToast(toast.id)} aria-label="Cerrar aviso" className="flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-[color:var(--muted)]"><X className="size-4" aria-hidden /></button>
            </div>
          ))}
        </div>
      </div>
    </ToastContext.Provider>
  );
}

export function useToastContext(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToastContext must be used within a ToastProvider');
  }
  return context;
}
