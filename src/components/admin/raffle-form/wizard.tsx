'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Loader2 } from 'lucide-react';
import { createRaffle } from '../../../lib/actions/admin';
import { EMPTY_RAFFLE_FORM, toRaffleInput, validateStep, type FormErrors, type FormStep, type RaffleFormState } from '../../../lib/raffle/form';
import { ENTRY_MODES, formatPrice } from '../../../lib/raffle/labels';
import { useToast } from '../../../hooks/use-toast';
import { cn } from '../../../lib/utils';
import { Button, Notice } from '../../ui/kit';
import { clearDraft, loadDraft, saveDraft } from './draft-storage';
import { DateFields, MoneyFields, PrizeFields, focusFirstError, type SetField } from './fields';
import { SAVE_BLOCKED, usePhotoUploads, type UpdatePhotos } from './photo-fields';
import { RafflePreview, RaffleTimeline } from './preview';
import { useFeatured } from './use-featured';

const STEPS: Array<{ key: FormStep; label: string; title: string }> = [
  { key: 'premio', label: 'Premio', title: '¿Qué vas a sortear?' },
  { key: 'dinero', label: 'Dinero y meta', title: '¿Cuánto cuesta y cuánto hay que vender?' },
  { key: 'fechas', label: 'Fechas y reglas', title: '¿Cuándo y con qué reglas?' },
  { key: 'revisar', label: 'Revisar', title: 'Revisa y publica' },
];
const stepOf = (errors: FormErrors, form: RaffleFormState, opts: { reviewHours: number; now: Date }) =>
  STEPS.slice(0, 3).filter((step) => Object.keys(validateStep(form, step.key, opts)).some((key) => key in errors));

type Props = {
  deadlines: { reviewHours: number; postponeDays: number; claimDays: number };
  /** Al duplicar: los datos del sorteo original, sin fechas */
  copy?: { id: string; form: RaffleFormState; title: string } | null;
  /** El destacado actual de la portada */
  featured: Array<{ id: string; title: string }>;
};

export function RaffleWizard({ deadlines, copy = null, featured }: Props) {
  const router = useRouter();
  const { showToast } = useToast();
  const [form, setForm] = useState<RaffleFormState>(copy?.form ?? EMPTY_RAFFLE_FORM);
  const [index, setIndex] = useState(0);
  /** Pasos en los que ya se intentó avanzar: solo ahí se muestran los errores */
  const [checked, setChecked] = useState<FormStep[]>([]);
  const [restored, setRestored] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'draft' | 'active' | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const typed = useRef(false);
  const step = STEPS[index];
  const opts = { reviewHours: deadlines.reviewHours, now: new Date() };
  const errors = checked.includes(step.key) ? validateStep(form, step.key, opts) : {};

  useEffect(() => {
    const draft = loadDraft(window.localStorage, copy?.id);
    if (draft) {
      setForm(draft);
      setRestored(true);
    }
  }, [copy?.id]);

  // Se guarda lo que hay en pantalla, también si una foto termina de subir después
  useEffect(() => {
    if (typed.current) saveDraft(window.localStorage, form, copy?.id);
  }, [form, copy?.id]);

  const set: SetField = (key, value) => {
    typed.current = true;
    setForm((prev) => ({ ...prev, [key]: value }));
    setError(null);
  };

  const updatePhotos: UpdatePhotos = (change) => {
    typed.current = true;
    setForm((prev) => ({ ...prev, photos: change(prev.photos) }));
    setError(null);
  };
  const uploads = usePhotoUploads(updatePhotos);
  const uploading = uploads.active > 0;
  const spotlight = useFeatured(featured, set, 'al publicar este sorteo');

  const goTo = (next: number) => {
    setIndex(next);
    setError(null);
    requestAnimationFrame(() => headingRef.current?.focus());
  };

  const advance = () => {
    const found = validateStep(form, step.key, opts);
    setChecked((prev) => [...prev, step.key]);
    if (Object.keys(found).length === 0) return goTo(index + 1);
    requestAnimationFrame(() => focusFirstError(found));
  };

  const save = async (status: 'draft' | 'active', replaces = spotlight.confirmed) => {
    if (uploading) return setError(SAVE_BLOCKED);
    // Se marcó en otra visita (borrador recuperado): se pregunta antes de publicar
    if (status === 'active' && form.is_trending && spotlight.ask && replaces.length === 0) return spotlight.ask((ids) => void save(status, ids));
    setBusy(status);
    setError(null);
    try {
      const result = await createRaffle({ ...toRaffleInput(form), status, replaces_featured: replaces });
      if (result.error || !result.data) return setError(result.error ?? 'No se pudo guardar.');
      typed.current = false;
      clearDraft(window.localStorage, copy?.id);
      showToast({ type: 'success', description: status === 'active' ? 'Sorteo publicado.' : 'Borrador guardado.' });
      router.push(`/administrador/sorteos/${result.data.id}`);
    } catch {
      setError('No llegó la respuesta. Lo que escribiste sigue aquí: antes de repetirlo, revisa en Sorteos si ya se guardó.');
    } finally {
      setBusy(null);
    }
  };

  const missing = validateStep(form, 'revisar', opts);
  const pendingSteps = stepOf(missing, form, opts);
  const complete = Object.keys(missing).length === 0;

  return (
    <div className="space-y-8">
      <nav aria-label="Pasos para crear el sorteo">
        <ol className="grid grid-cols-4 gap-2">
          {STEPS.map((item, position) => {
            const current = position === index;
            const done = position < 3 && position < index && !pendingSteps.includes(item);
            return (
              <li key={item.key}>
                <button type="button" onClick={() => goTo(position)} aria-current={current ? 'step' : undefined} className={cn('flex min-h-11 w-full flex-col gap-1.5 border-t-4 pt-2 text-left text-xs sm:text-sm', current ? 'border-[color:var(--foreground)] font-bold' : done ? 'border-[color:var(--success)]' : 'border-[color:var(--border-strong)] text-[color:var(--muted-foreground)]')}>
                  <span className="flex items-center gap-1">{done && <Check className="size-3.5 text-[color:var(--success)]" aria-hidden />}{position + 1}. {item.label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {copy && <Notice tone="info">Copiamos los datos de «{copy.title}». Faltan las fechas.</Notice>}
      {restored && (
        <Notice tone="info" title="Recuperamos lo que estabas escribiendo">
          <Button size="sm" variant="secondary" className="mt-2" onClick={() => { uploads.reset(); typed.current = false; clearDraft(window.localStorage, copy?.id); setForm(copy?.form ?? EMPTY_RAFFLE_FORM); setChecked([]); setRestored(false); goTo(0); }}>Empezar de cero</Button>
        </Notice>
      )}

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <form
          noValidate
          className="space-y-6"
          onSubmit={(event) => {
            event.preventDefault();
            if (step.key !== 'revisar') advance();
          }}
        >
          <h2 ref={headingRef} tabIndex={-1} className="text-xl font-bold outline-none">{step.title}</h2>
          {step.key === 'premio' && <PrizeFields form={form} set={set} errors={errors} updatePhotos={updatePhotos} uploads={uploads} onFeatured={spotlight.toggle} />}
          {step.key === 'dinero' && <MoneyFields form={form} set={set} errors={errors} />}
          {step.key === 'fechas' && (
            <>
              <DateFields form={form} set={set} errors={errors} />
              <RaffleTimeline form={form} deadlines={deadlines} />
            </>
          )}
          {step.key === 'revisar' && (
            <>
              {!complete && (
                <Notice tone="warning" title="Falta completar">
                  <ul className="mt-1 space-y-2">
                    {pendingSteps.map((item) => (
                      <li key={item.key}>
                        <button type="button" className="text-left underline" onClick={() => { setChecked((prev) => [...prev, item.key]); goTo(STEPS.indexOf(item)); }}>
                          {item.label}: {Object.values(validateStep(form, item.key, opts)).join(' ')}
                        </button>
                      </li>
                    ))}
                  </ul>
                </Notice>
              )}
              {form.photos.length === 0 && <Notice tone="warning" title="No tiene fotos">Puedes publicarlo así y se verá un dibujo en su lugar, pero la foto del premio es lo primero que mira la gente.</Notice>}
              <dl className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)] text-sm">
                {[
                  ['Premio', form.prize_description || '—'],
                  ['Modalidad', ENTRY_MODES[form.entry_mode]?.label],
                  ...(form.entry_mode === 'subscribers_only' ? [] : [['Precio por boleto', formatPrice(Number(form.ticket_price) || null)], ['Meta de boletos', form.min_tickets ? `${form.min_tickets} (solo la ves tú)` : '—'], ['Meta de dinero', form.min_amount ? `${formatPrice(Number(form.min_amount))} (solo la ves tú)` : '—']]),
                  ['Ganadores', form.total_winners || '—'],
                  ['Máximo por persona', form.max_entries_per_user || 'Sin límite'],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-4 py-2.5">
                    <dt className="text-[color:var(--muted-foreground)]">{label}</dt>
                    <dd className="text-right font-semibold [overflow-wrap:anywhere]">{value}</dd>
                  </div>
                ))}
              </dl>
              <RaffleTimeline form={form} deadlines={deadlines} />
              <p className="text-sm text-[color:var(--muted-foreground)]">Al publicar, el sorteo será visible y aceptará participaciones. Cuando haya participantes, el premio, el precio y la modalidad ya no se podrán cambiar.</p>
            </>
          )}

          {error && <p role="alert" className="text-sm font-medium text-[color:var(--danger)]">{error}</p>}
          {uploading && step.key === 'revisar' && <p className="text-sm font-medium text-[color:var(--muted-foreground)]">{SAVE_BLOCKED}</p>}
          <div className="flex flex-wrap items-center gap-3 border-t border-[color:var(--border)] pt-5">
            {index > 0 && <Button variant="ghost" onClick={() => goTo(index - 1)} disabled={busy !== null}>Atrás</Button>}
            <div className="ml-auto flex flex-wrap justify-end gap-3">
              {step.key === 'revisar' ? (
                <>
                  <Button variant="secondary" onClick={() => void save('draft')} disabled={busy !== null || uploading}>{busy === 'draft' && <Loader2 className="animate-spin" aria-hidden />} Guardar borrador</Button>
                  <Button onClick={() => void save('active')} disabled={busy !== null || !complete || uploading}>{busy === 'active' && <Loader2 className="animate-spin" aria-hidden />} Publicar</Button>
                </>
              ) : (
                <Button type="submit">Continuar</Button>
              )}
            </div>
          </div>
        </form>
        {spotlight.dialog}
        <aside className="lg:sticky lg:top-20 lg:self-start"><RafflePreview form={form} facts={step.key === 'revisar'} /></aside>
      </div>
    </div>
  );
}
