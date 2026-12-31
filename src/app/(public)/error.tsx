'use client';

import { startTransition, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ErrorPage } from '../../components/ui/error-page';

/** Falla de una página pública. El menú y el pie siguen ahí: no dependen de la base (ver layout.tsx). */
export default function PublicError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  useEffect(() => console.error(error), [error]);
  return (
    <div role="alert">
      <ErrorPage
        tone="sky"
        title="No pudimos cargar esta página"
        message="El problema está de nuestro lado. Vuelve a intentarlo; si sigue igual, espera unos minutos."
        action={<button type="button" onClick={() => startTransition(() => { router.refresh(); reset(); })}>Reintentar</button>}
      >
        <Link href="/">Ir al inicio</Link>
        <Link href="/ayuda">Pedir ayuda</Link>
        {error.digest && <p>Código del error: {error.digest}</p>}
      </ErrorPage>
    </div>
  );
}
