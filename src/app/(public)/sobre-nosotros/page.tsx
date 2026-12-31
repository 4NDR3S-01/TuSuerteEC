import type { Metadata } from "next";
import Link from "next/link";

import { BigTitle } from "../../../components/site/big-title";
import { SCENE_WRAP, Scene } from "../../../components/site/scene";
import { SITE } from "../../../config/site";
import { loadOrganizer, orElse } from "../../../lib/queries/site";

export const metadata: Metadata = {
  title: "Sobre nosotros",
  description: "Qué es TuSuerte y cómo funciona: pagos verificados, sorteos con compromiso previo y resultados verificables.",
  alternates: { canonical: "/sobre-nosotros" },
};

/** Lo que pasa en cada sorteo. Cada frase describe algo que el sistema hace; si cambia, cambia también este texto. */
const STAGES = [
  {
    title: "Antes",
    facts: [
      { title: "Las condiciones no empeoran", text: "Cuando un sorteo ya tiene participantes, el sistema impide cambiar el premio, el precio o adelantar las fechas." },
      { title: "Los pagos se revisan uno a uno", text: "Cada comprobante lo revisa una persona del equipo, que nunca puede aprobar sus propios pagos." },
    ],
  },
  {
    title: "Durante",
    facts: [
      { title: "La lista de boletos queda fija", text: "Al cerrar publicamos su huella y la de una semilla secreta. Si después cambiara un solo boleto, la huella sería otra." },
      { title: "El ganador sale de un cálculo", text: "En la fecha del sorteo se revela la semilla y un algoritmo publicado calcula los boletos ganadores." },
    ],
  },
  {
    title: "Después",
    facts: [
      { title: "Cualquiera puede repetirlo", text: "La semilla y la lista de boletos quedan publicadas. Puedes hacer el mismo cálculo en tu navegador." },
      { title: "Tu nombre sale abreviado", text: "En los resultados solo aparecen el nombre abreviado del ganador y su número de boleto." },
    ],
  },
] as const;

export default async function AboutPage() {
  const organizer = await orElse("el organizador", loadOrganizer, null);
  return (
    <>
      <Scene color="orange" className="about-opening">
        <div className={SCENE_WRAP}>
          <BigTitle as="h1">Sorteos en línea que puedes comprobar</BigTitle>
          <div className="about-lead">
            <p>{organizer?.legalName ?? SITE.name} opera una plataforma de sorteos en Ecuador. Las reglas se publican antes y el resultado se puede verificar después, para que no dependas de la confianza ciega.</p>
            {organizer?.legalName && (
              <dl className="about-operator">
                <div><dt>Organizador</dt><dd>{organizer.legalName}</dd></div>
                {organizer.taxId && <div><dt>RUC</dt><dd className="ticket-number">{organizer.taxId}</dd></div>}
                {organizer.address && <div><dt>Dirección</dt><dd>{organizer.address}</dd></div>}
              </dl>
            )}
          </div>
        </div>
      </Scene>

      <Scene color="night" className="about-stages">
        <div className={SCENE_WRAP}>
          <h2 className="sr-only">Qué pasa en cada sorteo</h2>
          {STAGES.map((stage) => (
            <section key={stage.title} className="split-row">
              <BigTitle as="p">{stage.title}</BigTitle>
              <dl data-reveal="rise">
                {stage.facts.map((fact) => <div key={fact.title}><dt>{fact.title}</dt><dd>{fact.text}</dd></div>)}
              </dl>
            </section>
          ))}
        </div>
      </Scene>

      <Scene color="sky">
        <div className={`${SCENE_WRAP} about-person`}>
          <div>
            <BigTitle>Una persona, una cuenta</BigTitle>
            <p className="mt-6 max-w-xl text-xl leading-relaxed" data-reveal="rise">El registro con cédula evita cuentas duplicadas y permite confirmar la identidad del ganador antes de entregar el premio.</p>
          </div>
          <dl data-reveal="rise">
            <div><dt>Comprobantes privados</dt><dd>Solo los ven su dueño y quien revisa los pagos.</dd></div>
            <div><dt>Todo queda registrado</dt><dd>Aprobaciones, cambios de sorteos y ejecuciones se guardan con quién los hizo y cuándo.</dd></div>
          </dl>
        </div>
      </Scene>

      <Scene color="gold">
        <div className={SCENE_WRAP}>
          <BigTitle>Comprueba un sorteo ya realizado</BigTitle>
          <p className="mt-6 max-w-2xl text-xl leading-relaxed">Entra a cualquier resultado y presiona «Verificar en mi navegador».</p>
          <div className="mt-10 flex flex-wrap items-center gap-x-8 gap-y-4">
            <Link href="/resultados" className="site-cta inline-flex min-h-16 items-center rounded-full px-10 text-xl font-bold">Ver resultados</Link>
            <Link href="/bases" className="inline-flex min-h-11 items-center text-lg font-bold underline underline-offset-4">Leer las bases</Link>
          </div>
        </div>
      </Scene>
    </>
  );
}
