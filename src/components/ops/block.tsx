'use client';

import { Component, Suspense, startTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Notice } from '../ui/kit';

class Boundary extends Component<{ children: ReactNode; onRetry: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Notice tone="danger" title="No se pudo cargar">
        <p>El resto de la página sigue funcionando.</p>
        <Button
          size="sm"
          variant="secondary"
          className="mt-3"
          onClick={() => startTransition(() => {
            this.props.onRetry();
            this.setState({ failed: false });
          })}
        >
          Reintentar
        </Button>
      </Notice>
    );
  }
}

/** Aísla una parte de la página: si falla al cargar, las demás siguen visibles */
export function Block({ children }: { children: ReactNode }) {
  const router = useRouter();
  return (
    <Boundary onRetry={() => router.refresh()}>
      <Suspense fallback={<div role="status" className="h-40 animate-pulse rounded-2xl bg-[color:var(--muted)] motion-reduce:animate-none"><span className="sr-only">Cargando</span></div>}>{children}</Suspense>
    </Boundary>
  );
}
