import type { ReactNode } from "react";
import { BrandMark } from "../ui/brand-mark";

interface AuthPageLayoutProps {
  readonly title: string;
  readonly description: string;
  readonly highlights: readonly string[];
  readonly callout?: ReactNode;
  readonly children: ReactNode;
  /** Ancho del formulario */
  readonly wide?: boolean;
}

/** Páginas de acceso: el mensaje sobre el color de la marca y el formulario al lado; en el celular el formulario va primero */
export function AuthPageLayout({ title, description, highlights, callout, children, wide = false }: AuthPageLayoutProps) {
  return (
    <section className="grid lg:min-h-[calc(100svh-4rem)] lg:grid-cols-2">
      <div className="page-band relative overflow-hidden px-4 pt-6 pb-8 sm:px-8 lg:py-16 lg:pl-[max(2rem,calc((100vw-80rem)/2+2rem))] lg:pr-14" data-color="orange">
        <BrandMark className="pointer-events-none absolute -right-24 -bottom-20 hidden w-[34rem] -rotate-12 text-[#ff9142] lg:block" />
        <div className="relative lg:sticky lg:top-32">
          <h1 className="max-w-xl text-[clamp(2rem,4.2vw,4rem)]">{title}</h1>
          <p className="mt-4 max-w-md text-lg leading-relaxed">{description}</p>
          <ul className="mt-8 hidden max-w-md divide-y divide-[#0d1b45]/30 border-y border-[#0d1b45]/30 font-medium lg:block">
            {highlights.map((item) => <li key={item} className="py-4">{item}</li>)}
          </ul>
          {callout ? <div className="mt-8 hidden max-w-md lg:block">{callout}</div> : null}
        </div>
      </div>
      <div className="px-4 py-8 sm:px-8 lg:flex lg:items-start lg:justify-center lg:py-16">
        <div className={`mx-auto w-full ${wide ? "max-w-2xl" : "max-w-md"}`}>{children}</div>
      </div>
    </section>
  );
}
