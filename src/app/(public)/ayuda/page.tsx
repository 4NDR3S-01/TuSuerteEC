import type { Metadata } from "next";
import Link from "next/link";

import FaqSearch from "../../../components/help/faq-search";
import { PageBand } from "../../../components/layout/page-band";
import { FAQS } from "../../../config/help";
import { instagramUrl, whatsappUrl } from "../../../config/site";
import { loadContact } from "../../../lib/queries/site";

export const metadata: Metadata = {
  title: "Centro de ayuda",
  description: "Respuestas sobre cómo participar, pagos, verificación de resultados y entrega de premios en TuSuerte.",
  alternates: { canonical: "/ayuda" },
};

const DOCUMENTS = [
  { href: "/bases", label: "Bases de los sorteos" },
  { href: "/terminos", label: "Términos y condiciones" },
  { href: "/privacidad", label: "Política de privacidad" },
  { href: "/reembolsos", label: "Política de reembolsos" },
];

export default async function HelpPage() {
  const contact = await loadContact();
  const channels = [
    contact.whatsapp && { title: "WhatsApp", detail: contact.whatsapp, href: whatsappUrl(contact.whatsapp, "Hola, necesito ayuda con TuSuerte"), external: true },
    contact.email && { title: "Correo", detail: contact.email, href: `mailto:${contact.email}`, external: false },
    contact.phone && { title: "Teléfono", detail: contact.phone, href: `tel:${contact.phone.replace(/\s/g, "")}`, external: false },
    contact.instagram && { title: "Instagram", detail: contact.instagram, href: instagramUrl(contact.instagram), external: true },
    contact.facebook && { title: "Facebook", detail: contact.facebook.replace("https://", ""), href: contact.facebook, external: true },
  ].filter(Boolean) as Array<{ title: string; detail: string; href: string; external: boolean }>;

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQS.map((faq) => ({ "@type": "Question", name: faq.question, acceptedAnswer: { "@type": "Answer", text: faq.answer } })),
  };

  return (
    <>
      <PageBand title="¿En qué te ayudamos?" description="Busca tu duda o escríbenos por el canal que prefieras." aside={<a href="#contacto" className="inline-flex min-h-11 items-center font-bold underline underline-offset-4">Hablar con una persona</a>} />

      <div className="mx-auto grid w-full max-w-7xl gap-x-16 gap-y-12 px-4 py-12 sm:px-8 sm:py-16 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,0.7fr)]">
        <section aria-labelledby="faq-title">
          <h2 id="faq-title" className="mb-6 text-3xl sm:text-4xl">Preguntas frecuentes</h2>
          <FaqSearch entries={FAQS} />
        </section>
        <nav aria-labelledby="docs-title" className="lg:sticky lg:top-28 lg:self-start">
          <h2 id="docs-title" className="text-3xl">Documentos</h2>
          <ul className="mt-6 divide-y divide-[color:var(--border-strong)] border-y border-[color:var(--border-strong)]">
            {DOCUMENTS.map((item) => (
              <li key={item.href}><Link href={item.href} className="flex min-h-14 items-center font-semibold hover:underline">{item.label}</Link></li>
            ))}
          </ul>
        </nav>
      </div>

      <section id="contacto" className="scroll-mt-16 bg-[color:var(--muted)]">
        <div className="mx-auto w-full max-w-7xl px-4 py-14 sm:px-8 sm:py-20">
          <h2 className="text-4xl sm:text-6xl">Habla con nosotros</h2>
          {contact.hours && <p className="mt-4 text-lg">Atendemos en este horario: {contact.hours}.</p>}
          {channels.length > 0 ? (
            <ul className="mt-8 divide-y divide-[color:var(--border-strong)] border-y border-[color:var(--border-strong)]">
              {channels.map((channel) => (
                <li key={channel.title}>
                  <a
                    href={channel.href}
                    {...(channel.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                    className="group grid min-h-16 items-center gap-x-8 py-4 sm:grid-cols-[12rem_minmax(0,1fr)]"
                  >
                    <span className="text-[color:var(--muted-foreground)]">{channel.title}</span>
                    <span className="text-xl font-bold break-all group-hover:underline sm:text-2xl">{channel.detail}</span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-6 max-w-2xl text-lg">Estamos habilitando nuestros canales de atención. Si ya tienes cuenta, revisa tus avisos dentro de la app.</p>
          )}
          <p className="mt-8 flex max-w-3xl gap-4 border-l-4 border-[color:var(--accent)] pl-5 leading-relaxed">
            <span><strong>Cuidado con las estafas.</strong> Solo pagamos premios y recibimos pagos a través de esta plataforma. Nunca te pediremos dinero para «liberar» un premio ni datos de tus tarjetas.</span>
          </p>
        </div>
      </section>

      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd).replace(/</g, "\\u003c") }} />
    </>
  );
}
