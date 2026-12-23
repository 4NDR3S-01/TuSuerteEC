import type { Metadata } from "next";
import Link from "next/link";

import { PageBand } from "../../../components/layout/page-band";
import { SITE } from "../../../config/site";
import { loadOrganizer } from "../../../lib/queries/site";

export const metadata: Metadata = {
  title: "Sobre nosotros",
  description: "Qué es TuSuerte y cómo funciona: pagos verificados, sorteos con compromiso previo y resultados verificables.",
  alternates: { canonical: "/sobre-nosotros" },
};

const PRINCIPLES = [
  { title: "Resultados verificables", text: "Publicamos el compromiso de la semilla antes del sorteo y la semilla después. Cualquier persona puede repetir el cálculo." },
  { title: "Pagos revisados uno a uno", text: "Cada comprobante lo revisa una persona del equipo, que nunca puede aprobar sus propios pagos." },
  { title: "Condiciones que no empeoran", text: "Cuando un sorteo ya tiene participantes, el sistema impide cambiar el premio, el precio o adelantar las fechas." },
  { title: "Una cuenta por persona", text: "El registro con cédula evita cuentas duplicadas y asegura que el premio llegue a su ganador." },
  { title: "Privacidad por defecto", text: "Los comprobantes son privados y en los resultados solo aparece el nombre abreviado del ganador." },
  { title: "Registro de auditoría", text: "Aprobaciones, cambios de sorteos y ejecuciones quedan registrados con quién los hizo y cuándo." },
] as const;

export default async function AboutPage() {
  const { legalName } = await loadOrganizer();
  return (
    <>
      <PageBand
        color="orange"
        title="Sorteos en línea que puedes comprobar"
        description={`${legalName ?? SITE.name} opera una plataforma de sorteos en Ecuador. Las reglas se publican antes y el resultado se puede verificar después, para que no dependas de la confianza ciega.`}
      />
      <section className="mx-auto grid w-full max-w-7xl gap-x-16 gap-y-8 px-4 py-14 sm:px-8 sm:py-20 lg:grid-cols-[0.8fr_1.2fr]">
        <div className="lg:sticky lg:top-28 lg:self-start">
          <h2 className="text-4xl sm:text-6xl">Lo que garantiza el sistema</h2>
          <p className="mt-5 max-w-md text-lg text-[color:var(--muted-foreground)]">Son reglas que la plataforma aplica sola; no dependen de que alguien se acuerde de cumplirlas.</p>
        </div>
        <dl className="divide-y divide-[color:var(--border-strong)] border-y border-[color:var(--border-strong)]">
          {PRINCIPLES.map((item) => (
            <div key={item.title} className="grid gap-x-8 gap-y-2 py-6 sm:grid-cols-[14rem_minmax(0,1fr)]">
              <dt className="text-xl font-bold">{item.title}</dt>
              <dd className="leading-relaxed text-[color:var(--muted-foreground)]">{item.text}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="bg-[#f2c13f] text-[#0d1b45]">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-14 sm:px-8 sm:py-20 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl">
            <h2 className="text-4xl sm:text-5xl">Comprueba un sorteo ya realizado</h2>
            <p className="mt-4 text-lg">Entra a cualquier resultado y presiona «Verificar en mi navegador».</p>
          </div>
          <Link href="/resultados" className="inline-flex min-h-13 shrink-0 items-center justify-center rounded-full bg-[#0d1b45] px-8 font-bold text-white hover:underline">Ver resultados</Link>
        </div>
      </section>
    </>
  );
}
