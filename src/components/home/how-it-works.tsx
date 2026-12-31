import Link from 'next/link';
import { FilmStory } from './film-story';

/** La película del boleto. Con `opening` abre la portada, cuando no hay ningún sorteo que mostrar. */
export function HowItWorks({ copy, opening = false }: { /** Textos de la portada */ copy: (key: string) => string; opening?: boolean }) {
  // Debajo de «Cómo funciona» cada paso es un subtítulo; en la portada no hay título que los agrupe
  const Step = opening ? 'h2' : 'h3';
  return (
    <FilmStory
      anchorId="como-funciona"
      opening={opening}
      panels={[
        opening ? (
          <div key="inicio">
            <h1 className="text-[clamp(2.5rem,4.2vw,4.9rem)]">{copy('opening_title')}</h1>
            <p className="mt-4 max-w-lg text-lg leading-relaxed lg:mt-6">
              {copy('opening_text')}
            </p>
            <p className="mt-5 lg:mt-8">
              <Link href="/registro" className="site-cta inline-flex min-h-13 items-center justify-center rounded-full px-7 text-base font-bold">Crear mi cuenta</Link>
            </p>
          </div>
        ) : (
          <h2 key="inicio" className="film-title">{copy('how_title')}</h2>
        ),
        ...[1, 2, 3, 4].map((step) => (
          <div key={step}>
            <Step className="film-step">{copy(`step${step}_title`)}</Step>
            <p className="mt-5 max-w-lg text-xl leading-relaxed lg:mt-6">{copy(`step${step}_text`)}</p>
          </div>
        )),
      ]}
    />
  );
}
