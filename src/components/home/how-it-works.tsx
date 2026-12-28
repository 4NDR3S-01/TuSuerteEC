import Link from 'next/link';
import { FilmStory } from './film-story';

const STORY = [
  {
    title: 'Pagas por transferencia o QR',
    text: 'Ves el total exacto antes de pagar. Después subes la foto del comprobante desde tu celular.',
  },
  {
    title: 'Una persona revisa tu pago',
    text: 'Si todo está bien, tu boleto recibe su número único. Si algo no cuadra, te decimos el motivo para que lo corrijas.',
  },
  {
    title: 'El sistema sortea a la hora fijada',
    text: 'Nadie elige al ganador a mano. Al cerrar la venta publicamos la lista de boletos y su huella digital; el resultado sale de un cálculo que puedes repetir tú.',
  },
  {
    title: 'Aceptas el premio y te lo entregamos',
    text: 'Te avisamos en tu cuenta y por correo. Cuando aceptas, te contactamos para coordinar la entrega.',
  },
];

/** La película del boleto. Con `opening` abre la portada, cuando no hay ningún sorteo que mostrar. */
export function HowItWorks({ opening = false }: { opening?: boolean }) {
  // Debajo de «Cómo funciona» cada paso es un subtítulo; en la portada no hay título que los agrupe
  const Step = opening ? 'h2' : 'h3';
  return (
    <FilmStory
      anchorId="como-funciona"
      opening={opening}
      panels={[
        opening ? (
          <div key="inicio">
            <h1 className="text-[clamp(2.5rem,4.2vw,4.9rem)]">El próximo sorteo está por salir</h1>
            <p className="mt-4 max-w-lg text-lg leading-relaxed lg:mt-6">
              Compras tu boleto, una persona verifica tu pago y el ganador sale de un cálculo que puedes comprobar desde tu celular.
            </p>
            <p className="mt-5 lg:mt-8">
              <Link href="/registro" className="site-cta inline-flex min-h-13 items-center justify-center rounded-full px-7 text-base font-bold">Crear mi cuenta</Link>
            </p>
            <p className="mt-4 text-sm font-medium lg:mt-8">Solo para mayores de 18 años.</p>
          </div>
        ) : (
          <h2 key="inicio" className="film-title">Cómo funciona</h2>
        ),
        ...STORY.map((scene) => (
          <div key={scene.title}>
            <Step className="film-step">{scene.title}</Step>
            <p className="mt-5 max-w-lg text-xl leading-relaxed lg:mt-6">{scene.text}</p>
          </div>
        )),
      ]}
    />
  );
}
