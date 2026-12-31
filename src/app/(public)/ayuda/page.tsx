import type { CSSProperties } from "react";
import type { Metadata } from "next";

import { HelpCenter } from "../../../components/help/help-center";
import { BigTitle } from "../../../components/site/big-title";
import { SCENE_WRAP, Scene } from "../../../components/site/scene";
import { HELP_TOPICS } from "../../../config/help";
import { instagramUrl, whatsappUrl } from "../../../config/site";
import { loadContact, orElse } from "../../../lib/queries/site";
import { fillTokens, toFaq } from "../../../lib/site/documents";
import { loadTexts, tokenValues } from "../../../lib/site/store";
import type { ContactSettings } from "../../../lib/settings";

export const metadata: Metadata = {
  title: "Centro de ayuda",
  description: "Respuestas sobre cómo participar, pagos, verificación de resultados y entrega de premios en TuSuerte.",
  alternates: { canonical: "/ayuda" },
};

type Channel = { title: string; detail: string; action: string; href: string; external?: boolean };

/** Solo los canales configurados, del más directo al menos directo */
function contactChannels(contact: ContactSettings): Channel[] {
  const channels: Array<Channel | null> = [
    contact.whatsapp ? { title: "WhatsApp", detail: contact.whatsapp, action: "Escribir", href: whatsappUrl(contact.whatsapp, "Hola, necesito ayuda con TuSuerte"), external: true } : null,
    contact.email ? { title: "Correo", detail: contact.email, action: "Enviar correo", href: `mailto:${contact.email}` } : null,
    contact.phone ? { title: "Teléfono", detail: contact.phone, action: "Llamar", href: `tel:${contact.phone.replace(/\s/g, "")}` } : null,
    contact.instagram ? { title: "Instagram", detail: contact.instagram.replace("https://", ""), action: "Abrir", href: instagramUrl(contact.instagram), external: true } : null,
    contact.facebook ? { title: "Facebook", detail: contact.facebook.replace("https://", ""), action: "Abrir", href: contact.facebook, external: true } : null,
  ];
  return channels.filter((channel) => channel !== null);
}

const WARNING = "Solo pagamos premios y recibimos pagos a través de esta plataforma. Nunca te pediremos dinero para «liberar» un premio ni datos de tus tarjetas.";

const newTab = (channel: Channel) => (channel.external ? { target: "_blank", rel: "noopener noreferrer" } : {});

export default async function HelpPage() {
  const texts = await loadTexts("ayuda");
  const values = await tokenValues(texts);
  const questions = texts.questions.map(toFaq).map((faq) => ({ ...faq, answer: fillTokens(faq.answer, values) }));
  const topics = HELP_TOPICS.filter((topic) => questions.some((faq) => faq.topic === topic.id));
  const contact = await orElse("los canales de atención", loadContact, null);
  const [main, ...others] = contact ? contactChannels(contact) : [];

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: questions.map((faq) => ({ "@type": "Question", name: faq.question, acceptedAnswer: { "@type": "Answer", text: faq.answer } })),
  };

  return (
    <>
      <HelpCenter title="¿En qué te ayudamos?" topics={topics} entries={questions} hasContact={Boolean(main)} />

      <Scene id="contacto" color="orange" className="contact">
        <div className={SCENE_WRAP}>
          {main ? (
            <>
              <BigTitle>Habla con nosotros</BigTitle>
              {contact?.hours && <p className="mt-5 text-xl">Atendemos en este horario: {contact.hours}.</p>}
              <a href={main.href} {...newTab(main)} className="contact-ticket" style={{ "--length": main.detail.length } as CSSProperties}>
                <span className="contact-ticket-body">
                  <span>{main.title}</span>
                  <span className="ticket-number">{main.detail}</span>
                </span>
                <span className="contact-ticket-stub">{main.action}</span>
              </a>
              {others.length > 0 && (
                <ul className="contact-others">
                  {others.map((channel) => (
                    <li key={channel.title}>
                      <a href={channel.href} {...newTab(channel)}><span>{channel.title}</span> <strong>{channel.detail}</strong></a>
                    </li>
                  ))}
                </ul>
              )}
              <div className="contact-more">
                <h3>Cuidado con las estafas</h3>
                <p>{WARNING}</p>
              </div>
            </>
          ) : (
            // Sin un canal que ofrecer, el título no lo promete
            <>
              <BigTitle>Cuidado con las estafas</BigTitle>
              <p className="mt-6 max-w-3xl text-xl leading-relaxed sm:text-2xl">{WARNING}</p>
              <div className="contact-more">
                <h3>Contacto</h3>
                <p>
                  {contact
                    ? "Todavía no hay un canal de atención publicado. Si ya tienes cuenta, revisa tus avisos dentro de la app."
                    : "No pudimos cargar los canales de atención. Vuelve a abrir esta página en unos minutos."}
                </p>
              </div>
            </>
          )}
        </div>
      </Scene>

      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd).replace(/</g, "\\u003c") }} />
    </>
  );
}
