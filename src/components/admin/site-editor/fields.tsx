'use client';

import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { HELP_TOPICS, type HelpTopic } from '../../../config/help';
import {
  HOME_QUESTIONS, HOME_SECTIONS, LEGAL_LIMITS, LEGAL_TOKENS, MAX_QUESTIONS, QUESTION_LIMITS, TEXT_TOKENS, TOKENS,
  type FieldGroup, type LegalContent, type SectionState, type SiteQuestion,
} from '../../../lib/site/documents';
import { cn } from '../../../lib/utils';
import { Button, Field, Input, inputStyles } from '../../ui/kit';

/** Cambia de lugar un elemento de la lista */
function move<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

function MoveButtons({ name, index, count, onMove }: { name: string; index: number; count: number; onMove: (to: number) => void }) {
  const style = 'flex size-11 items-center justify-center rounded-lg hover:bg-[color:var(--muted)] disabled:opacity-30';
  return (
    <div className="flex">
      <button type="button" className={style} disabled={index === 0} onClick={() => onMove(index - 1)} aria-label={`Subir ${name}`}><ArrowUp className="size-4" aria-hidden /></button>
      <button type="button" className={style} disabled={index === count - 1} onClick={() => onMove(index + 1)} aria-label={`Bajar ${name}`}><ArrowDown className="size-4" aria-hidden /></button>
    </div>
  );
}

/** Texto con su límite a la vista cuando se acerca */
function TextField({ id, label, value, max, long = false, hint, rows = 3, onChange }: { id: string; label: string; value: string; max: number; long?: boolean; hint?: string; rows?: number; onChange: (value: string) => void }) {
  const near = value.length > max * 0.8;
  const props = { id, value, maxLength: max, 'aria-invalid': value.trim() === '' || undefined };
  return (
    <Field label={label} htmlFor={id} hint={near ? `${value.length} de ${max} caracteres` : hint}>
      {long ? <textarea {...props} rows={rows} className={inputStyles} onChange={(event) => onChange(event.target.value)} /> : <Input {...props} onChange={(event) => onChange(event.target.value)} />}
    </Field>
  );
}

export function TokenList({ tokens }: { tokens: readonly string[] }) {
  return (
    <details className="text-sm">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Datos que se actualizan solos</summary>
      <p className="text-[color:var(--muted-foreground)]">Escríbelos con sus llaves. Salen de Ajustes, así el texto no queda viejo.</p>
      <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {tokens.map((token) => <div key={token}><dt className="inline font-mono">{`{${token}}`}</dt> <dd className="inline text-[color:var(--muted-foreground)]">{TOKENS[token]}</dd></div>)}
      </dl>
    </details>
  );
}

export function SectionsEditor({ sections, onChange }: { sections: SectionState[]; onChange: (sections: SectionState[]) => void }) {
  return (
    <fieldset>
      <legend className="text-lg font-bold">Secciones</legend>
      <p className="mb-3 text-sm text-[color:var(--muted-foreground)]">Van después del premio y de «Cómo funciona», que siempre salen, igual que el cierre y el pie.</p>
      <ol className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)]">
        {sections.map((section, index) => (
          <li key={section.id} className="flex items-center justify-between gap-4 py-1">
            <label className={cn('flex min-h-11 flex-1 cursor-pointer items-center gap-3 font-semibold', section.hidden && 'text-[color:var(--muted-foreground)]')}>
              <input type="checkbox" checked={!section.hidden} onChange={(event) => onChange(sections.map((row) => (row.id === section.id ? { ...row, hidden: !event.target.checked } : row)))} className="size-5 accent-[color:var(--accent)]" />
              {HOME_SECTIONS[section.id]}{section.hidden && ' (oculta)'}
            </label>
            <MoveButtons name={HOME_SECTIONS[section.id]} index={index} count={sections.length} onMove={(to) => onChange(move(sections, index, to))} />
          </li>
        ))}
      </ol>
    </fieldset>
  );
}

export function GroupsEditor({ groups, fields, onChange }: { groups: FieldGroup[]; fields: Record<string, string>; onChange: (fields: Record<string, string>) => void }) {
  return (
    <>
      {groups.map((group) => (
        <fieldset key={group.title}>
          <legend className="text-lg font-bold">{group.title}</legend>
          {group.hint && <p className="text-sm text-[color:var(--muted-foreground)]">{group.hint}</p>}
          <div className="mt-3 space-y-4">
            {group.fields.map((def) => (
              <TextField key={def.key} id={`site-${def.key}`} label={def.label} value={fields[def.key]} max={def.max} long={def.long} hint={def.tokens ? `{${def.tokens.join('}, {')}} se cambia por la fecha del sorteo.` : undefined} onChange={(value) => onChange({ ...fields, [def.key]: value })} />
            ))}
          </div>
        </fieldset>
      ))}
      <TokenList tokens={TEXT_TOKENS} />
    </>
  );
}

export function QuestionsEditor({ questions, onChange }: { questions: SiteQuestion[]; onChange: (questions: SiteQuestion[]) => void }) {
  const change = (id: string, data: Partial<SiteQuestion>) => onChange(questions.map((item) => (item.id === id ? { ...item, ...data } : item)));
  const add = () => {
    const id = crypto.randomUUID();
    onChange([...questions, { id, question: '', answer: '', topic: HELP_TOPICS[0].id, keywords: '', linkHref: '', linkLabel: '' }]);
    // La pregunta nueva queda abierta y lista para escribir
    requestAnimationFrame(() => {
      const row = document.getElementById(`item-${id}`) as HTMLDetailsElement | null;
      if (row) row.open = true;
      document.getElementById(`q-${id}`)?.focus();
    });
  };
  return (
    <>
      <p className="text-sm text-[color:var(--muted-foreground)]">En Ayuda se agrupan por tema. Las {HOME_QUESTIONS} primeras salen también en la página de inicio.</p>
      <ol className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)]">
        {questions.map((item, index) => (
          <li key={item.id} className="flex items-start gap-2">
            <details id={`item-${item.id}`} className="min-w-0 flex-1">
              <summary className="min-h-11 cursor-pointer py-3 font-semibold [overflow-wrap:anywhere]">{index + 1}. {item.question || 'Pregunta nueva'}</summary>
              <div className="space-y-4 pb-6">
                <TextField id={`q-${item.id}`} label="Pregunta" value={item.question} max={QUESTION_LIMITS.question} onChange={(question) => change(item.id, { question })} />
                <TextField id={`a-${item.id}`} label="Respuesta" long rows={5} value={item.answer} max={QUESTION_LIMITS.answer} onChange={(answer) => change(item.id, { answer })} />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Tema" htmlFor={`t-${item.id}`}>
                    <select id={`t-${item.id}`} value={item.topic} onChange={(event) => change(item.id, { topic: event.target.value as HelpTopic })} className={inputStyles}>{HELP_TOPICS.map((topic) => <option key={topic.id} value={topic.id}>{topic.title}</option>)}</select>
                  </Field>
                  <Field label="Otras palabras (opcional)" htmlFor={`k-${item.id}`} hint="Con las que la gente busca lo mismo."><Input id={`k-${item.id}`} value={item.keywords} maxLength={QUESTION_LIMITS.keywords} onChange={(event) => change(item.id, { keywords: event.target.value })} /></Field>
                  <Field label="Enlace (opcional)" htmlFor={`h-${item.id}`} hint="Por ejemplo /resultados"><Input id={`h-${item.id}`} value={item.linkHref} maxLength={QUESTION_LIMITS.linkHref} onChange={(event) => change(item.id, { linkHref: event.target.value })} /></Field>
                  <Field label="Texto del enlace" htmlFor={`l-${item.id}`}><Input id={`l-${item.id}`} value={item.linkLabel} maxLength={QUESTION_LIMITS.linkLabel} onChange={(event) => change(item.id, { linkLabel: event.target.value })} /></Field>
                </div>
                <Button variant="ghost" size="sm" onClick={() => onChange(questions.filter((row) => row.id !== item.id))}>Quitar esta pregunta</Button>
              </div>
            </details>
            <MoveButtons name={`la pregunta ${index + 1}`} index={index} count={questions.length} onMove={(to) => onChange(move(questions, index, to))} />
          </li>
        ))}
      </ol>
      {questions.length < MAX_QUESTIONS && <Button variant="secondary" onClick={add}><Plus aria-hidden /> Agregar pregunta</Button>}
      <TokenList tokens={TEXT_TOKENS} />
    </>
  );
}

export function LegalEditor({ content, onChange }: { content: LegalContent; onChange: (content: LegalContent) => void }) {
  return (
    <>
      <TextField id="legal-intro" label="Introducción" long rows={2} value={content.intro} max={LEGAL_LIMITS.intro} onChange={(intro) => onChange({ ...content, intro })} />
      <details className="text-sm">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Cómo dar formato</summary>
        <ul className="space-y-1 text-[color:var(--muted-foreground)]">
          <li><code>## Título</code> empieza una sección. Sale en el índice.</li>
          <li><code>- Punto</code> hace una lista y <code>1. Paso</code>, una numerada.</li>
          <li><code>**negrita**</code>, <code>*cursiva*</code> y <code>[texto](/reembolsos)</code> para un enlace.</li>
          <li>Cada línea es un párrafo.</li>
        </ul>
      </details>
      <TextField id="legal-body" label="Texto" long rows={26} value={content.body} max={LEGAL_LIMITS.body} onChange={(body) => onChange({ ...content, body })} />
      <TokenList tokens={LEGAL_TOKENS} />
    </>
  );
}
