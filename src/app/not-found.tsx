import Link from 'next/link';
import { BrandMark } from '../components/ui/brand-mark';
import { Logo } from '../components/ui/logo';

export default function NotFound() {
  return (
    <main id="contenido" className="relative flex min-h-screen flex-col justify-between gap-12 overflow-hidden bg-[#ff7a1a] px-4 py-8 text-[#0d1b45] sm:px-12">
      <BrandMark className="pointer-events-none absolute -right-20 -bottom-24 w-[min(120vw,46rem)] -rotate-12 text-[#ff9142]" />
      <div className="relative"><Logo /></div>
      <div className="relative max-w-3xl">
        <h1 className="text-[clamp(2.5rem,7vw,5.5rem)] leading-none font-extrabold tracking-tight">Esta página no está</h1>
        <p className="mt-5 max-w-lg text-lg">El enlace puede estar mal escrito o el contenido ya no está disponible.</p>
        <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-3">
          <Link href="/" className="inline-flex min-h-13 items-center rounded-full bg-[#0d1b45] px-7 font-bold text-white hover:underline">Ir al inicio</Link>
          <Link href="/sorteos" className="inline-flex min-h-11 items-center font-bold underline underline-offset-4">Ver sorteos</Link>
          <Link href="/ayuda" className="inline-flex min-h-11 items-center font-bold underline underline-offset-4">Pedir ayuda</Link>
        </div>
      </div>
      <p className="relative text-sm">Error 404</p>
    </main>
  );
}
