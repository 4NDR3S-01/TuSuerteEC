'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { useToast } from '../../../hooks/use-toast';
import { discardSiteDraft, publishSite, restoreSiteVersion, saveSiteDraft, type SiteResult } from '../../../lib/actions/site';
import { formatDateTime, plural } from '../../../lib/format';
import { SITE_DOCUMENTS, groupsOf, type ContentChange, type SiteContent, type SiteDocumentId } from '../../../lib/site/documents';
import type { EditorState } from '../../../lib/site/store';
import { Dialog } from '../../ui/dialog';
import { Button, Notice } from '../../ui/kit';
import { GroupsEditor, LegalEditor, QuestionsEditor, SectionsEditor } from './fields';

export type VersionRow = { number: number; at: string; author: string | null };
type Asking = { kind: 'publish' } | { kind: 'discard' } | { kind: 'restore'; version: VersionRow } | { kind: 'leave'; href: string };

const LEGAL_EFFECT: Partial<Record<SiteDocumentId, string>> = { bases: 'Los sorteos ya publicados conservan las bases que tenían.' };

/** Editor de una página del sitio. Guardar solo cambia el borrador; publicar es un paso aparte que muestra qué cambia. */
export function SiteEditor({ id, initial, versions }: { id: SiteDocumentId; initial: EditorState; versions: VersionRow[] }) {
  const router = useRouter();
  const { showToast } = useToast();
  const [editor, setEditor] = useState(initial);
  const [content, setContent] = useState<SiteContent>(initial.content);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const dirty = JSON.stringify(content) !== JSON.stringify(editor.content);
  const { path, kind } = SITE_DOCUMENTS[id];

  // Salir con algo sin guardar pregunta antes, también en los enlaces del panel
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element).closest?.('a[href]');
      if (!(link instanceof HTMLAnchorElement) || link.target === '_blank' || event.ctrlKey || event.metaKey || event.shiftKey || link.getAttribute('href')!.startsWith('#')) return;
      event.preventDefault();
      event.stopPropagation();
      setError(null);
      setAsking({ kind: 'leave', href: link.getAttribute('href')! });
    };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty]);

  const run = useCallback(async (work: () => Promise<SiteResult>): Promise<EditorState | null> => {
    setBusy(true);
    setError(null);
    const result = await work().catch((): SiteResult => ({ success: false, error: 'No hay conexión. Lo que escribiste sigue aquí: vuelve a intentarlo.' }));
    setBusy(false);
    if (result.success === false) {
      setError(result.error);
      return null;
    }
    setEditor(result.editor);
    setContent(result.editor.content);
    return result.editor;
  }, []);

  const save = () => run(() => saveSiteDraft(id, editor.state, content));
  const saveOnly = async () => {
    const saved = await save();
    if (saved) showToast({ type: 'success', description: saved.hasDraft ? 'Borrador guardado. El sitio no cambia hasta que publiques.' : 'Es igual a lo publicado: no quedó ningún borrador.' });
  };
  const preview = async (width?: number) => {
    // La ventana se abre antes de esperar: después, el navegador la bloquearía
    const view = window.open('about:blank', width ? 'vista-celular' : 'vista-computadora', width ? `width=${width},height=844` : undefined);
    if (dirty && !(await save())) return view?.close();
    const url = `/api/sitio/vista-previa?pagina=${id}`;
    if (view) view.location.href = url;
    else setError('El navegador bloqueó la ventana. Permite las ventanas emergentes de este sitio.');
  };
  const review = async () => {
    const saved = dirty ? await save() : editor;
    if (!saved) return;
    if (saved.changes.length === 0) return showToast({ type: 'info', description: 'No hay cambios que publicar.' });
    setAsking({ kind: 'publish' });
  };

  const confirm = async () => {
    if (!asking) return;
    if (asking.kind === 'leave') {
      setEditor({ ...editor, content });
      setAsking(null);
      return router.push(asking.href);
    }
    const done = await run(() => (asking.kind === 'publish' ? publishSite(id, editor.state) : asking.kind === 'discard' ? discardSiteDraft(id, editor.state) : restoreSiteVersion(id, editor.state, asking.version.number)));
    if (!done) return;
    setAsking(null);
    showToast({ type: 'success', description: asking.kind === 'publish' ? 'Publicado. Ya se ve en el sitio.' : asking.kind === 'discard' ? 'Borrador descartado.' : 'Versión cargada como borrador. Revísala y publícala.' });
    router.refresh();
  };

  let form: ReactNode;
  if ('body' in content) form = <LegalEditor content={content} onChange={setContent} />;
  else if ('questions' in content) form = <QuestionsEditor questions={content.questions} onChange={(questions) => setContent({ questions })} />;
  else form = (
    <>
      {content.sections.length > 0 && <SectionsEditor sections={content.sections} onChange={(sections) => setContent({ ...content, sections })} />}
      <GroupsEditor groups={groupsOf(id)} fields={content.fields} onChange={(fields) => setContent({ ...content, fields })} />
    </>
  );

  const [publishing, blocked] = [asking?.kind === 'publish', editor.problems.length > 0];
  const status = dirty ? 'Cambios sin guardar' : editor.hasDraft ? 'Borrador sin publicar' : 'Igual a lo publicado';
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="min-w-0 space-y-9">
        {kind === 'legal' && <Notice tone="warning">Es un texto legal. Consulta con tu abogado antes de publicar un cambio.</Notice>}
        <div className="space-y-9">{form}</div>
        <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 -mx-4 border-t border-[color:var(--border)] bg-[color:var(--background)] px-4 py-3 lg:bottom-0 lg:mx-0 lg:px-0">
          {error && !asking && <p role="alert" className="mb-2 text-sm font-medium text-[color:var(--danger)]">{error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <p role="status" className="w-full text-sm font-semibold sm:mr-auto sm:w-auto">{status}</p>
            <Button variant="secondary" className="flex-1 sm:flex-none" onClick={() => void saveOnly()} disabled={busy || !dirty}>{busy && <Loader2 className="animate-spin" aria-hidden />} Guardar borrador</Button>
            <Button className="flex-1 sm:flex-none" onClick={() => void review()} disabled={busy || (!dirty && !editor.hasDraft)}>Publicar</Button>
          </div>
        </div>
      </div>

      <aside className="space-y-8 lg:sticky lg:top-24 lg:h-fit">
        <section className="space-y-2">
          <h2 className="font-bold">Vista previa</h2>
          <p className="text-sm text-[color:var(--muted-foreground)]">Solo tú ves el borrador.</p>
          <Button variant="secondary" block onClick={() => void preview()} disabled={busy}>Ver en computadora</Button>
          <Button variant="secondary" block onClick={() => void preview(390)} disabled={busy}>Ver en celular</Button>
          <a href={path} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center text-sm font-semibold underline">Abrir la página</a>
          {editor.hasDraft && <Button variant="ghost" block onClick={() => { setError(null); setAsking({ kind: 'discard' }); }} disabled={busy}>Descartar el borrador</Button>}
        </section>
        <section className="space-y-2">
          <h2 className="font-bold">Versiones</h2>
          {versions.length === 0 ? <p className="text-sm text-[color:var(--muted-foreground)]">Rige el texto original. Aquí quedará cada cambio que publiques.</p> : (
            <ol className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)] text-sm">
              {versions.map((version, index) => (
                <li key={version.number} className="py-2">
                  <p className="font-semibold">Versión {version.number}{index === 0 && ' · publicada'}</p>
                  <p className="text-[color:var(--muted-foreground)]">{version.author ?? 'Texto original'} · {formatDateTime(version.at)}</p>
                  {index > 0 && <button type="button" onClick={() => { setError(null); setAsking({ kind: 'restore', version }); }} className="min-h-11 font-semibold underline">Volver a esta versión</button>}
                </li>
              ))}
            </ol>
          )}
        </section>
      </aside>

      {asking && (
        <Dialog
          title={publishing ? 'Publicar en el sitio' : asking.kind === 'discard' ? 'Descartar el borrador' : asking.kind === 'restore' ? `Volver a la versión ${asking.version.number}` : 'Tienes cambios sin guardar'}
          cta={publishing ? 'Publicar ahora' : asking.kind === 'discard' ? 'Descartar' : asking.kind === 'restore' ? 'Cargar como borrador' : 'Salir sin guardar'}
          danger={asking.kind === 'discard' || asking.kind === 'leave'}
          busy={busy} error={error} blocked={publishing && blocked}
          onClose={() => { setAsking(null); setError(null); }}
          onSubmit={confirm}
        >
          {publishing && blocked && <Notice tone="danger" title="Falta corregir antes de publicar"><ul className="list-disc pl-4">{editor.problems.slice(0, 8).map((problem) => <li key={problem}>{problem}</li>)}</ul></Notice>}
          {publishing && !blocked && (
            <>
              <p className="text-sm">{plural(editor.changes.length, 'cambio')}. Se verá en el sitio al momento y podrás volver a la versión anterior. {LEGAL_EFFECT[id]}</p>
              <Changes changes={editor.changes} />
            </>
          )}
          {asking.kind === 'discard' && <p className="text-sm">Se pierde lo que cambiaste desde la última publicación. El sitio queda igual.</p>}
          {asking.kind === 'restore' && <p className="text-sm">Se carga como borrador para que la revises. {editor.hasDraft || dirty ? 'Reemplaza lo que tienes ahora sin publicar.' : 'El sitio no cambia hasta que publiques.'}</p>}
          {asking.kind === 'leave' && <p className="text-sm">Si sales ahora, se pierden. Vuelve y presiona «Guardar borrador» para conservarlos.</p>}
        </Dialog>
      )}
    </div>
  );
}

function Changes({ changes }: { changes: ContentChange[] }) {
  return (
    <ul className="max-h-[45dvh] space-y-4 overflow-y-auto text-sm" tabIndex={0} aria-label="Qué cambia">
      {changes.map((change, index) => (
        <li key={index} className="[overflow-wrap:anywhere]">
          <p className="font-semibold">{change.label}</p>
          {change.before !== null && <p className="whitespace-pre-line text-[color:var(--muted-foreground)] line-through">{change.before || '(vacío)'}</p>}
          {change.after !== null && <p className="whitespace-pre-line">{change.after || '(vacío)'}</p>}
        </li>
      ))}
    </ul>
  );
}
