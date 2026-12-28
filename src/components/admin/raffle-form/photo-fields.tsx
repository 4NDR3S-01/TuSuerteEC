'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { insertInOrder, movePhoto, type FormPhoto } from '../../../lib/raffle/form';
import { MAX_CAPTION, MAX_RAFFLE_PHOTOS } from '../../../lib/raffle/photos';
import { uploadPhoto } from '../../../lib/upload-client';
import { cn } from '../../../lib/utils';
import { Badge, Button, Input, buttonStyles } from '../../ui/kit';
import { PrizeImage } from '../../raffles/prize-image';

/** Aviso para quien intenta guardar con fotos todavía subiendo */
export const SAVE_BLOCKED = 'No se puede guardar mientras algo sube.';

/** Cambia las fotos a partir de las últimas: así lo que se edita mientras otra foto sube no se pisa */
export type UpdatePhotos = (change: (photos: FormPhoto[]) => FormPhoto[]) => void;

type UploadItem = { id: number; name: string; progress: number; error: string | null };

/** Las subidas viven en quien guarda el formulario: siguen aunque se cambie de paso */
export function usePhotoUploads(update: UpdatePhotos) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const [leftOut, setLeftOut] = useState<string | null>(null);
  const counter = useRef(0);
  const controllers = useRef(new Map<number, AbortController>());
  /** Orden en que se eligieron los archivos que siguen en curso; `url` se llena cuando la foto ya está puesta */
  const sequence = useRef<Array<{ id: number; url?: string }>>([]);

  const patch = (id: number, change: Partial<UploadItem>) => setItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...change } : item)));
  const drop = (id: number) => {
    controllers.current.delete(id);
    sequence.current = sequence.current.filter((entry) => entry.id !== id || entry.url);
    if (sequence.current.every((entry) => entry.url)) sequence.current = [];
  };

  const add = (files: File[], room: number) => {
    const accepted = files.slice(0, Math.max(room, 0));
    const rest = files.slice(accepted.length);
    setLeftOut(rest.length ? `Solo caben ${accepted.length} foto${accepted.length === 1 ? '' : 's'} más. No se subió: ${rest.map((file) => file.name).join(', ')}.` : null);

    for (const file of accepted) {
      const id = (counter.current += 1);
      const controller = new AbortController();
      controllers.current.set(id, controller);
      sequence.current.push({ id });
      setItems((prev) => [...prev, { id, name: file.name, progress: 0, error: null }]);
      uploadPhoto(file, 'raffle-prizes', (sent) => patch(id, { progress: sent }), controller.signal)
        .then(({ url, transparent }) => {
          if (!controllers.current.has(id)) return;
          // Cada foto va en el lugar en que se eligió, aunque otra termine antes
          const at = sequence.current.findIndex((entry) => entry.id === id);
          const placed = (entries: Array<{ url?: string }>) => entries.flatMap((entry) => (entry.url ? [entry.url] : []));
          const before = placed(sequence.current.slice(0, at).reverse());
          const after = placed(sequence.current.slice(at + 1));
          sequence.current[at].url = url;
          update((photos) => insertInOrder(photos, { url, caption: null, transparent }, before, after));
          controllers.current.delete(id);
          if (sequence.current.every((entry) => entry.url)) sequence.current = [];
          setItems((prev) => prev.filter((item) => item.id !== id));
        })
        .catch((error: unknown) => {
          if (!controllers.current.has(id)) return;
          drop(id);
          // Cancelada por la persona: no hay nada que avisar
          if (controller.signal.aborted) return setItems((prev) => prev.filter((item) => item.id !== id));
          patch(id, { error: error instanceof Error ? error.message : 'No se pudo subir la foto.' });
        });
    }
  };

  /** Cancela todo lo que sube y olvida los avisos: lo que termine después ya no se agrega */
  const reset = () => {
    controllers.current.forEach((controller) => controller.abort());
    controllers.current.clear();
    sequence.current = [];
    setItems([]);
    setLeftOut(null);
  };

  return {
    items,
    leftOut,
    /** Fotos que todavía se están enviando (las que fallaron ya no cuentan) */
    active: items.filter((item) => !item.error).length,
    add,
    reset,
    cancel: (id: number) => controllers.current.get(id)?.abort(),
    dismiss: (id: number) => setItems((prev) => prev.filter((item) => item.id !== id)),
    dismissLeftOut: () => setLeftOut(null),
  };
}

export type PhotoUploads = ReturnType<typeof usePhotoUploads>;

type Focus = { url: string | null; kind: 'before' | 'after' | 'item' };

export function PhotoFields({ photos, update, uploads }: { photos: FormPhoto[]; update: UpdatePhotos; uploads: PhotoUploads }) {
  const [announcement, setAnnouncement] = useState('');
  const listRef = useRef<HTMLOListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const focusNext = useRef<Focus | null>(null);

  const total = photos.length + uploads.active;
  const full = total >= MAX_RAFFLE_PHOTOS;

  // Tras mover o quitar, el foco sigue a la foto
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    const item = target.url === null ? null : listRef.current?.querySelector<HTMLElement>(`[data-photo="${CSS.escape(target.url)}"]`);
    if (!item) return inputRef.current?.focus();
    const button = target.kind === 'item' ? null : item.querySelector<HTMLElement>(`[data-move="${target.kind}"]:not(:disabled)`) ?? item.querySelector<HTMLElement>('[data-move]:not(:disabled)');
    (button ?? item).focus();
  }, [photos]);

  const move = (url: string, index: number, step: -1 | 1) => {
    focusNext.current = { url, kind: step === -1 ? 'before' : 'after' };
    setAnnouncement(`Foto ${index + 1} movida a la posición ${index + 1 + step} de ${photos.length}.`);
    update((current) => {
      const from = current.findIndex((photo) => photo.url === url);
      return movePhoto(current, from, from + step);
    });
  };

  const remove = (url: string, index: number) => {
    const neighbour = photos[index + 1] ?? photos[index - 1];
    focusNext.current = { url: neighbour?.url ?? null, kind: 'item' };
    setAnnouncement(`Foto ${index + 1} quitada. Quedan ${photos.length - 1}.`);
    update((current) => current.filter((photo) => photo.url !== url));
  };

  const setCaption = (url: string, value: string) => update((current) => current.map((photo) => (photo.url === url ? { ...photo, caption: value || null } : photo)));

  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm font-semibold">Fotos del premio</p>
        <p className="mt-0.5 text-xs text-[color:var(--muted-foreground)]">La primera es la principal. Hasta {MAX_RAFFLE_PHOTOS} fotos; las puedes ordenar.</p>
      </div>

      {photos.length > 0 && (
        <ol ref={listRef} className="space-y-3">
          {photos.map((photo, index) => {
            const captionId = `rf-photo-caption-${index}`;
            const length = photo.caption?.length ?? 0;
            return (
              <li key={photo.url} data-photo={photo.url} tabIndex={-1} className="flex flex-col gap-3 rounded-2xl border border-[color:var(--border)] bg-[color:var(--card)] p-3 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--ring)] sm:flex-row">
                <div className="size-24 shrink-0 overflow-hidden rounded-xl bg-[color:var(--muted)] sm:size-28">
                  <PrizeImage url={photo.url} alt={`Vista de la foto ${index + 1}`} sizes="112px" className="size-full object-cover" />
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-bold">Foto {index + 1}</p>
                    {index === 0 && <Badge tone="accent">Principal</Badge>}
                    {typeof photo.transparent === 'boolean' && <Badge>{photo.transparent ? 'Flotará sobre el color' : 'Se mostrará a pantalla completa'}</Badge>}
                  </div>
                  <div className="space-y-1">
                    <label htmlFor={captionId} className="block text-xs font-semibold">Texto corto <span className="sr-only">de la foto {index + 1}</span></label>
                    <Input id={captionId} value={photo.caption ?? ''} maxLength={MAX_CAPTION} aria-describedby={`${captionId}-count`} onChange={(event) => setCaption(photo.url, event.target.value)} />
                    <p id={`${captionId}-count`} className="text-right text-xs tabular-nums text-[color:var(--muted-foreground)]">{length} de {MAX_CAPTION}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" data-move="before" disabled={index === 0} aria-label={`Mover antes: foto ${index + 1}`} onClick={() => move(photo.url, index, -1)}><ChevronUp aria-hidden /> Mover antes</Button>
                    <Button size="sm" variant="secondary" data-move="after" disabled={index === photos.length - 1} aria-label={`Mover después: foto ${index + 1}`} onClick={() => move(photo.url, index, 1)}><ChevronDown aria-hidden /> Mover después</Button>
                    <Button size="sm" variant="ghost" aria-label={`Quitar: foto ${index + 1}`} onClick={() => remove(photo.url, index)}><Trash2 aria-hidden /> Quitar</Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <ul aria-live="polite" className="space-y-2">
        {uploads.items.map((item) => (
          <li key={item.id} className={cn('rounded-xl border p-3 text-sm', item.error ? 'border-[color:var(--danger)]/40 bg-[color:var(--danger-soft)]' : 'border-[color:var(--border)] bg-[color:var(--muted)]')}>
            <p className="font-semibold [overflow-wrap:anywhere]">{item.name}</p>
            {item.error ? (
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-[color:var(--danger)]">{item.error}</p>
                <Button size="sm" variant="ghost" aria-label={`Descartar el aviso de ${item.name}`} onClick={() => uploads.dismiss(item.id)}>Descartar</Button>
              </div>
            ) : (
              <div className="mt-1.5 flex items-center gap-3">
                <progress value={Math.round(item.progress * 100)} max={100} aria-label={`Subiendo ${item.name}`} className="h-2 min-w-0 flex-1 accent-[color:var(--accent)]" />
                <span className="text-xs tabular-nums text-[color:var(--muted-foreground)]">{item.progress >= 1 ? 'Procesando' : `${Math.round(item.progress * 100)} %`}</span>
                <Button size="sm" variant="ghost" aria-label={`Cancelar la subida de ${item.name}`} onClick={() => uploads.cancel(item.id)}>Cancelar</Button>
              </div>
            )}
          </li>
        ))}
        {uploads.leftOut && (
          <li className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--warning)]/30 bg-[color:var(--warning-soft)] p-3 text-xs font-medium">
            <span className="[overflow-wrap:anywhere]">{uploads.leftOut}</span>
            <Button size="sm" variant="ghost" onClick={uploads.dismissLeftOut}>Entendido</Button>
          </li>
        )}
      </ul>

      <div className="flex flex-wrap items-center gap-3">
        <label className={cn(buttonStyles({ variant: 'secondary' }), 'cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[color:var(--ring)]', full && 'pointer-events-none opacity-55')}>
          {uploads.active > 0 ? <Loader2 className="animate-spin" aria-hidden /> : <ImagePlus aria-hidden />} Subir fotos
          <input
            ref={inputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            disabled={full}
            onChange={(event) => {
              uploads.add(Array.from(event.target.files ?? []), MAX_RAFFLE_PHOTOS - total);
              event.target.value = '';
            }}
          />
        </label>
        <p className="text-xs text-[color:var(--muted-foreground)]">{full ? `Llegaste al máximo de ${MAX_RAFFLE_PHOTOS} fotos.` : `${total} de ${MAX_RAFFLE_PHOTOS} fotos. Usa fotos reales del premio: dan más confianza que una imagen de catálogo.`}</p>
      </div>

      <p role="status" className="sr-only">{announcement}</p>
    </div>
  );
}
