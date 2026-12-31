import type { Metadata } from "next";
import Link from "next/link";

import { BigTitle } from "../../../components/site/big-title";
import { SCENE_WRAP, Scene } from "../../../components/site/scene";
import { loadOrganizer, orElse } from "../../../lib/queries/site";
import { fillTokens } from "../../../lib/site/documents";
import { loadTexts, tokenValues } from "../../../lib/site/store";

export const metadata: Metadata = {
  title: "Sobre nosotros",
  description: "Qué es TuSuerte y cómo funciona: pagos verificados, sorteos con compromiso previo y resultados verificables.",
  alternates: { canonical: "/sobre-nosotros" },
};

/** Tres momentos de cada sorteo, con dos hechos cada uno */
const STAGES = [{ title: "Antes", key: "before" }, { title: "Durante", key: "during" }, { title: "Después", key: "after" }] as const;

export default async function AboutPage() {
  const [organizer, texts] = await Promise.all([orElse("el organizador", loadOrganizer, null), loadTexts("nosotros")]);
  const values = await tokenValues(texts);
  const copy = (key: string) => fillTokens(texts.fields[key], values);
  return (
    <>
      <Scene color="orange" className="about-opening">
        <div className={SCENE_WRAP}>
          <BigTitle as="h1">{copy("opening_title")}</BigTitle>
          <div className="about-lead">
            <p>{copy("opening_text")}</p>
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
                {[1, 2].map((fact) => <div key={fact}><dt>{copy(`${stage.key}${fact}_title`)}</dt><dd>{copy(`${stage.key}${fact}_text`)}</dd></div>)}
              </dl>
            </section>
          ))}
        </div>
      </Scene>

      <Scene color="sky">
        <div className={`${SCENE_WRAP} about-person`}>
          <div>
            <BigTitle>{copy("person_title")}</BigTitle>
            <p className="mt-6 max-w-xl text-xl leading-relaxed" data-reveal="rise">{copy("person_text")}</p>
          </div>
          <dl data-reveal="rise">
            <div><dt>{copy("person1_title")}</dt><dd>{copy("person1_text")}</dd></div>
            <div><dt>{copy("person2_title")}</dt><dd>{copy("person2_text")}</dd></div>
          </dl>
        </div>
      </Scene>

      <Scene color="gold">
        <div className={SCENE_WRAP}>
          <BigTitle>{copy("check_title")}</BigTitle>
          <p className="mt-6 max-w-2xl text-xl leading-relaxed">{copy("check_text")}</p>
          <div className="mt-10 flex flex-wrap items-center gap-x-8 gap-y-4">
            <Link href="/resultados" className="site-cta inline-flex min-h-16 items-center rounded-full px-10 text-xl font-bold">Ver resultados</Link>
            <Link href="/bases" className="inline-flex min-h-11 items-center text-lg font-bold underline underline-offset-4">Leer las bases</Link>
          </div>
        </div>
      </Scene>
    </>
  );
}
