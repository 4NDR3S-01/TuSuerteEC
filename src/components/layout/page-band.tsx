import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

type PageBandProps = {
  title: ReactNode;
  description?: ReactNode;
  /** El color llega hasta detrás del menú flotante */
  color?: 'sky' | 'night' | 'orange' | 'gold';
  back?: { href: string; label: string };
  /** Acciones o datos a la derecha del título */
  aside?: ReactNode;
  /** Deja espacio para que el contenido suba sobre la franja */
  overlap?: boolean;
  children?: ReactNode;
};

/** Franja de color que abre cada página pública */
export function PageBand({ title, description, color = 'sky', back, aside, overlap = false, children }: PageBandProps) {
  return (
    <div className={`page-band ${overlap ? 'pb-32 sm:pb-40' : 'pb-10 sm:pb-14'}`} data-color={color}>
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 sm:px-8 sm:pt-10">
        {back && (
          <Link href={back.href} className="mb-4 inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline">
            <ArrowLeft className="size-4" aria-hidden /> {back.label}
          </Link>
        )}
        <div className="flex flex-col gap-x-12 gap-y-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 max-w-4xl">
            <h1 className="text-[clamp(2.3rem,5.4vw,4.75rem)] [overflow-wrap:anywhere]">{title}</h1>
            {description && <p className="mt-4 max-w-2xl text-pretty text-lg leading-relaxed">{description}</p>}
          </div>
          {aside && <div className="shrink-0">{aside}</div>}
        </div>
        {children}
      </div>
    </div>
  );
}
