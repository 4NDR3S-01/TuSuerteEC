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

/** Páginas de acceso: mensaje y formulario sobre un mismo fondo de marca; el mensaje queda fijo si el formulario es largo */
export function AuthPageLayout({ title, description, highlights, callout, children, wide = false }: AuthPageLayoutProps) {
  return (
    <section className="page-band auth-page relative overflow-clip lg:min-h-svh" data-color="orange">
      <BrandMark className="auth-mark pointer-events-none absolute -bottom-28 -left-24 hidden w-[38rem] -rotate-12 lg:block" />
      <div className={`relative mx-auto grid w-full max-w-7xl gap-8 px-4 pt-4 pb-10 sm:px-8 lg:gap-16 lg:pt-12 lg:pb-20 ${wide ? "lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" : "lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] lg:items-center"}`}>
        <div className={wide ? "lg:sticky lg:top-32 lg:self-start" : undefined}>
          <h1 className="max-w-xl text-[clamp(2rem,4.2vw,4rem)]">{title}</h1>
          <p className="mt-4 max-w-md text-lg leading-relaxed">{description}</p>
          <ul className="mt-8 hidden max-w-md divide-y divide-current/30 border-y border-current/30 font-medium lg:block">
            {highlights.map((item) => <li key={item} className="py-4">{item}</li>)}
          </ul>
          {callout ? <div className="mt-8 hidden max-w-md lg:block">{callout}</div> : null}
        </div>
        <div className={`auth-form mx-auto w-full ${wide ? "max-w-2xl" : "max-w-md"}`}>{children}</div>
      </div>
    </section>
  );
}
