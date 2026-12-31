import type { Metadata } from 'next';
import Link from 'next/link';
import { ErrorPage } from '../components/ui/error-page';
import { Logo } from '../components/ui/logo';

export const metadata: Metadata = { title: 'Página no encontrada' };

export default function NotFound() {
  return (
    <main id="contenido" className="relative flex flex-col">
      {/* Azul noche sobre naranja y blanco en el tema oscuro, igual que la pantalla de abajo */}
      <div className="absolute top-6 left-4 z-10 text-[#0d1b45] sm:left-8 xl:left-[max(2rem,calc((100vw-80rem)/2+2rem))] dark:text-white"><Logo /></div>
      <ErrorPage
        code="404"
        tone="orange"
        title="Esta página no está"
        message="El enlace puede estar mal escrito o el contenido ya no está disponible."
        action={<Link href="/">Ir al inicio</Link>}
      >
        <Link href="/sorteos">Ver sorteos</Link>
        <Link href="/resultados">Ver resultados</Link>
        <Link href="/ayuda">Pedir ayuda</Link>
      </ErrorPage>
    </main>
  );
}
