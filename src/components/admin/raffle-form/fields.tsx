'use client';

import { useState, type ReactNode } from 'react';
import { ImagePlus, Loader2 } from 'lucide-react';
import { fromLocalInput } from '../../../lib/datetime-input';
import type { FormErrors, RaffleFormState } from '../../../lib/raffle/form';
import { ENTRY_MODES, PRIZE_CATEGORIES, formatDateTime, formatPrice } from '../../../lib/raffle/labels';
import { uploadFile } from '../../../lib/upload-client';
import { cn } from '../../../lib/utils';
import { Button, Field, Input, buttonStyles, inputStyles } from '../../ui/kit';
import { RaffleCosts } from '../raffle-costs';
import { LockedField } from './locked-field';

export type SetField = <K extends keyof RaffleFormState>(key: K, value: RaffleFormState[K]) => void;
type GroupProps = { form: RaffleFormState; set: SetField; errors: FormErrors; locked?: FormErrors };
type TextKey = 'title' | 'prize_description' | 'ticket_price' | 'total_winners' | 'max_entries_per_user' | 'start_date' | 'end_date' | 'draw_date';

const IDS: Partial<Record<keyof RaffleFormState, string>> = {
  title: 'rf-title', prize_description: 'rf-prize', ticket_price: 'rf-price', min_tickets: 'rf-min', prize_cost: 'rf-cost', extra_costs: 'rf-extra',
  total_winners: 'rf-winners', max_entries_per_user: 'rf-max', start_date: 'rf-start', end_date: 'rf-end', draw_date: 'rf-draw',
};

/** Lleva el foco al primer campo con error */
export function focusFirstError(errors: FormErrors) {
  const first = (Object.keys(IDS) as Array<keyof RaffleFormState>).find((key) => errors[key]);
  if (first) document.getElementById(IDS[first]!)?.focus();
}

function TextField({ form, set, errors, locked = {}, name, label, hint, required, shown, ...input }: GroupProps & { name: TextKey; label: string; hint?: string; required?: boolean; shown?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'form' | 'name' | 'value' | 'onChange'>) {
  if (locked[name]) return <LockedField label={label} value={shown ?? (form[name] || '—')} reason={locked[name]!} />;
  const id = IDS[name]!;
  return (
    <Field label={label} htmlFor={id} hint={hint} error={errors[name]} required={required}>
      <Input id={id} value={form[name]} onChange={(event) => set(name, event.target.value)} aria-invalid={Boolean(errors[name])} aria-describedby={errors[name] ? `${id}-error` : undefined} {...input} />
    </Field>
  );
}

const Wide = ({ children }: { children: ReactNode }) => <div className="sm:col-span-2">{children}</div>;

export function PrizeFields(props: GroupProps) {
  const { form, set, locked = {} } = props;
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    try {
      set('photos', [{ url: await uploadFile(file, 'raffle-prizes'), caption: form.photos[0]?.caption ?? null }, ...form.photos.slice(1)]);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'No se pudo subir la imagen.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Wide>
        <p className="text-sm font-semibold">Foto del premio</p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          {form.photos[0] && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={form.photos[0].url} alt="Foto del premio" className="size-24 rounded-xl object-cover" />
          )}
          <label className={cn(buttonStyles({ variant: 'secondary' }), 'cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[color:var(--ring)]', uploading && 'pointer-events-none opacity-60')}>
            {uploading ? <Loader2 className="animate-spin" aria-hidden /> : <ImagePlus aria-hidden />} {form.photos[0] ? 'Cambiar foto' : 'Subir foto'}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={uploading} onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ''; }} />
          </label>
          {form.photos[0] && <Button variant="ghost" onClick={() => set('photos', form.photos.slice(1))}>Quitar</Button>}
        </div>
        {uploadError ? <p role="alert" className="mt-2 text-xs font-medium text-[color:var(--danger)]">{uploadError}</p> : <p className="mt-2 text-xs text-[color:var(--muted-foreground)]">Usa una foto real del premio: da más confianza que una imagen de catálogo.</p>}
      </Wide>
      <Wide><TextField {...props} name="title" label="Título" maxLength={120} required /></Wide>
      <Wide><TextField {...props} name="prize_description" label="Qué recibe el ganador" hint="Marca, modelo, año, color y lo que incluye" maxLength={500} required /></Wide>
      {locked.prize_category ? (
        <LockedField label="Categoría" value={PRIZE_CATEGORIES[form.prize_category]?.label ?? form.prize_category} reason={locked.prize_category} />
      ) : (
        <Field label="Categoría" htmlFor="rf-category">
          <select id="rf-category" className={inputStyles} value={form.prize_category} onChange={(event) => set('prize_category', event.target.value)}>
            {Object.entries(PRIZE_CATEGORIES).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </Field>
      )}
      <Wide>
        <Field label="Descripción" htmlFor="rf-desc">
          <textarea id="rf-desc" rows={4} className={inputStyles} value={form.description} onChange={(event) => set('description', event.target.value)} maxLength={3000} />
        </Field>
      </Wide>
      <label className="flex min-h-11 items-center gap-3 text-sm sm:col-span-2">
        <input type="checkbox" checked={form.is_trending} onChange={(event) => set('is_trending', event.target.checked)} className="size-5 accent-[color:var(--accent)]" />
        Mostrar como destacado en la portada
      </label>
    </div>
  );
}

export function MoneyFields(props: GroupProps & { ticketsSold?: number }) {
  const { form, set, errors, locked = {}, ticketsSold = 0 } = props;
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {locked.entry_mode ? (
        <LockedField label="Modalidad" value={ENTRY_MODES[form.entry_mode]?.label ?? form.entry_mode} reason={locked.entry_mode} />
      ) : (
        <Field label="Modalidad" htmlFor="rf-mode" hint={ENTRY_MODES[form.entry_mode]?.description}>
          <select id="rf-mode" className={inputStyles} value={form.entry_mode} onChange={(event) => set('entry_mode', event.target.value)}>
            {Object.entries(ENTRY_MODES).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </Field>
      )}
      {form.entry_mode !== 'subscribers_only' && (
        <>
          <TextField {...props} name="ticket_price" label="Precio por boleto (USD)" type="number" inputMode="decimal" min={0.01} step="0.01" shown={formatPrice(Number(form.ticket_price) || null)} required />
          <RaffleCosts values={form} ticketsSold={ticketsSold} errors={errors} goalLocked={locked.min_tickets} onChange={set} />
        </>
      )}
    </div>
  );
}

export function DateFields(props: GroupProps) {
  const { form, set } = props;
  const date = (key: 'start_date' | 'end_date' | 'draw_date') => formatDateTime(fromLocalInput(form[key]));
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <TextField {...props} name="start_date" label="Abre" type="datetime-local" hint="Vacío: abre al publicar. Hora de Ecuador." shown={date('start_date')} />
      <TextField {...props} name="end_date" label="Cierra la participación" type="datetime-local" shown={date('end_date')} required />
      <TextField {...props} name="draw_date" label="Fecha del sorteo" type="datetime-local" shown={date('draw_date')} required />
      <TextField {...props} name="total_winners" label="Cantidad de ganadores" type="number" min={1} max={1000} required />
      <TextField {...props} name="max_entries_per_user" label="Máximo por persona" hint="Vacío: sin límite" type="number" min={1} shown={form.max_entries_per_user || 'Sin límite'} />
      <Wide>
        <Field label="Condiciones adicionales" htmlFor="rf-terms" hint="Se muestran en la página del sorteo, junto a las bases generales">
          <textarea id="rf-terms" rows={4} className={inputStyles} value={form.terms} onChange={(event) => set('terms', event.target.value)} maxLength={5000} />
        </Field>
      </Wide>
    </div>
  );
}
