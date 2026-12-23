'use client';

import { startTransition, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Button, ButtonLink } from '../ui/kit';

/** Pantalla de error de cada zona del sitio: en español, con reintento y una salida */
export function PanelError({ error, reset, home, homeLabel }: { error: Error & { digest?: string }; reset: () => void; home: string; homeLabel: string }) {
  const router = useRouter();
  useEffect(() => console.error(error), [error]);
  return (
    <div role="alert" className="mx-auto w-full max-w-xl space-y-4 px-4 py-16">
      <h1 className="text-2xl font-extrabold">No se pudo cargar esta página</h1>
      <p className="text-[color:var(--muted-foreground)]">Tus datos están a salvo. Vuelve a intentarlo; si sigue igual, espera unos minutos.</p>
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => startTransition(() => { router.refresh(); reset(); })}>Reintentar</Button>
        <ButtonLink href={home} variant="secondary">{homeLabel}</ButtonLink>
      </div>
      {error.digest && <p className="text-xs text-[color:var(--muted-foreground)]">Código del error: {error.digest}</p>}
    </div>
  );
}
