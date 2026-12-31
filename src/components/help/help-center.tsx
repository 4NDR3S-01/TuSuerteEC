'use client';

import { useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import type { FaqItem, HelpTopic } from '../../config/help';
import { LEGAL_NAV_ITEMS } from '../../config/navigation';
import { searchFaqs } from '../../lib/site/faq-search';
import { BigTitle } from '../site/big-title';
import { SCENE_WRAP, Scene } from '../site/scene';

type HelpCenterProps = {
  title: string;
  topics: ReadonlyArray<{ id: HelpTopic; title: string }>;
  entries: ReadonlyArray<FaqItem>;
  hasContact: boolean;
};

/** Buscador y preguntas por tema. Sin JavaScript el buscador se oculta (site.css) y quedan los temas y las preguntas. */
export function HelpCenter({ title, topics, entries, hasContact }: Readonly<HelpCenterProps>) {
  const [query, setQuery] = useState('');
  const results = useRef<HTMLHeadingElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const searching = query.trim() !== '';
  const found = useMemo(() => searchFaqs(entries, query), [entries, query]);

  // En el celular, además, el foco sale del campo y se guarda el teclado que tapaba las respuestas
  const showResults = (event: FormEvent) => {
    event.preventDefault();
    if (!searching) return input.current?.focus();
    results.current?.focus({ preventScroll: true });
    results.current?.scrollIntoView();
  };
  const clear = () => {
    setQuery('');
    input.current?.focus();
  };

  return (
    <>
      <Scene color="sky" className="help-opening">
        <div className={SCENE_WRAP}>
          <BigTitle as="h1">{title}</BigTitle>
          <form role="search" className="help-search" onSubmit={showResults}>
            <label className="help-search-body">
              <span className="sr-only">Buscar en las preguntas frecuentes</span>
              <input ref={input} type="search" enterKeyHint="search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Pago, ganador, contraseña…" />
            </label>
            <button type="submit" className="help-search-stub"><span>Buscar</span></button>
          </form>
          <div className="help-shortcuts">
            <p role="status">{searching && (found.length === 1 ? '1 respuesta' : `${found.length} respuestas`)}</p>
            {!searching && (
              <nav aria-label="Temas de ayuda">
                <ul>
                  {topics.map((topic) => <li key={topic.id}><a href={`#${topic.id}`}>{topic.title}</a></li>)}
                </ul>
              </nav>
            )}
            {hasContact && <a href="#contacto">Hablar con una persona</a>}
          </div>
        </div>
      </Scene>

      <Scene color="paper" className="help-answers">
        <div className={SCENE_WRAP}>
          {searching ? (
            <section key="resultados" className="split-row">
              <h2 ref={results} tabIndex={-1} className="outline-none">Respuestas</h2>
              {found.length > 0 ? (
                <Questions items={found} open={found.length === 1} />
              ) : (
                <div>
                  <p className="text-xl">No encontramos una respuesta con esas palabras. Prueba con una sola, por ejemplo «pago».</p>
                  <button type="button" onClick={clear} className="site-cta mt-6 inline-flex min-h-13 items-center rounded-full px-7 font-bold">Ver todas las preguntas</button>
                </div>
              )}
            </section>
          ) : (
            // Se mueven las preguntas y no la sección: un enlace mide dónde está su ancla antes de desplazarse
            topics.map((topic) => (
              <section key={topic.id} id={topic.id} className="split-row">
                <h2>{topic.title}</h2>
                <Questions items={entries.filter((entry) => entry.topic === topic.id)} reveal />
              </section>
            ))
          )}
          <nav key="documentos" aria-labelledby="documentos" className="split-row">
            <h2 id="documentos">Documentos</h2>
            <ul className="help-documents">
              {LEGAL_NAV_ITEMS.map((item) => <li key={item.href}><Link href={item.href}>{item.label}</Link></li>)}
            </ul>
          </nav>
        </div>
      </Scene>
    </>
  );
}

function Questions({ items, open = false, reveal = false }: { items: ReadonlyArray<FaqItem>; open?: boolean; reveal?: boolean }) {
  return (
    <div className="help-questions" data-reveal={reveal ? 'rise' : undefined}>
      {items.map(({ question, answer, link }) => (
        <details key={question} open={open || undefined}>
          <summary><span>{question}</span><Plus aria-hidden /></summary>
          <div>
            <p>{answer}</p>
            {link && <Link href={link.href}>{link.label}</Link>}
          </div>
        </details>
      ))}
    </div>
  );
}
