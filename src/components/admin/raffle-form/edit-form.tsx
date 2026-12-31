'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { updateRaffle } from '../../../lib/actions/admin';
import { lockedFields, toRaffleInput, validateStep, type FormErrors, type RaffleFormState } from '../../../lib/raffle/form';
import { conditionChanges, type ConditionChange, type Conditions } from '../../../lib/raffle/conditions';
import { useToast } from '../../../hooks/use-toast';
import { Button, ButtonLink, Notice } from '../../ui/kit';
import { Dialog } from '../../ui/dialog';
import { DateFields, MoneyFields, PrizeFields, focusFirstError, type SetField } from './fields';
import { SAVE_BLOCKED, usePhotoUploads, type UpdatePhotos } from './photo-fields';
import { RafflePreview, RaffleTimeline } from './preview';
import { useFeatured } from './use-featured';

type Props = {
  raffle: { id: string; status: string; version: string; hasParticipants: boolean; ticketsSold: number; ticketsOnlyGoal: boolean; /** Personas a las que se avisa un cambio de condiciones */ audience: number };
  initial: RaffleFormState;
  deadlines: { reviewHours: number; postponeDays: number; claimDays: number };
  /** El destacado actual de la portada, si es otro sorteo */
  featured: Array<{ id: string; title: string }>;
};

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="space-y-5 border-t border-[color:var(--border)] pt-6 first:border-t-0 first:pt-0">
    <h2 className="text-xl font-bold">{title}</h2>
    {children}
  </section>
);

/** Con boletos vendidos, un cambio de condiciones se confirma viendo el antes y el después */
const RUNNING = ['active', 'verifying', 'closed'];

function conditionsOf(form: RaffleFormState): Conditions {
  const { end_date, draw_date, total_winners, max_entries_per_user, min_tickets, min_amount, terms } = toRaffleInput(form);
  return { end_date, draw_date, total_winners, max_entries_per_user, min_tickets: min_tickets ?? null, min_amount_cents: min_amount == null ? null : Math.round(min_amount * 100), terms };
}

export function RaffleEditForm({ raffle, initial, deadlines, featured }: Props) {
  const router = useRouter();
  const { showToast } = useToast();
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<FormErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [changes, setChanges] = useState<ConditionChange[] | null>(null);
  const locked = lockedFields(raffle);
  const href = `/administrador/sorteos/${raffle.id}`;
  const set: SetField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
    setError(null);
  };

  const updatePhotos: UpdatePhotos = (change) => {
    setForm((prev) => ({ ...prev, photos: change(prev.photos) }));
    setError(null);
  };
  const uploads = usePhotoUploads(updatePhotos);
  const uploading = uploads.active > 0;
  const spotlight = useFeatured(featured, set, raffle.status === 'draft' ? 'al publicar este sorteo' : 'al guardar los cambios');

  const save = async (confirmed = false) => {
    if (uploading) return setError(SAVE_BLOCKED);
    // Un sorteo antiguo puede incumplir reglas de hoy: solo se revisa lo que se está cambiando
    const datesChanged = form.end_date !== initial.end_date || form.draw_date !== initial.draw_date;
    const found = Object.fromEntries(
      Object.entries(validateStep(form, 'revisar', { reviewHours: deadlines.reviewHours, now: new Date() }))
        .filter(([key]) => !locked[key as keyof RaffleFormState] && (key === 'draw_date' ? datesChanged : form[key as keyof RaffleFormState] !== initial[key as keyof RaffleFormState])),
    ) as FormErrors;
    setErrors(found);
    if (Object.keys(found).length > 0) return requestAnimationFrame(() => focusFirstError(found));
    if (raffle.hasParticipants && RUNNING.includes(raffle.status) && !confirmed) {
      const pending = conditionChanges(conditionsOf(initial), conditionsOf(form));
      if (pending.length > 0) return setChanges(pending);
    }

    setBusy(true);
    setError(null);
    try {
      const result = await updateRaffle(raffle.id, { ...toRaffleInput(form), version: raffle.version, replaces_featured: spotlight.confirmed });
      if (result.error) return setError(result.error);
      showToast({ type: 'success', description: 'Cambios guardados.' });
      router.push(href);
    } catch {
      setError('No hay conexión. Lo que escribiste sigue aquí: vuelve a intentarlo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <form
        noValidate
        className="space-y-8"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {raffle.hasParticipants && raffle.status === 'active' && (
          <Notice tone="info">Ya hay participantes: las fechas solo se pueden postergar, la meta solo puede bajar y los límites no se pueden reducir. Si cambias una condición, les avisamos.</Notice>
        )}
        <Group title="Premio"><PrizeFields form={form} set={set} errors={errors} locked={locked} updatePhotos={updatePhotos} uploads={uploads} onFeatured={spotlight.toggle} /></Group>
        <Group title="Dinero y meta"><MoneyFields form={form} set={set} errors={errors} locked={locked} ticketsSold={raffle.ticketsSold} /></Group>
        <Group title="Fechas y reglas">
          <DateFields form={form} set={set} errors={errors} locked={locked} />
          {['draft', 'active'].includes(raffle.status) && <RaffleTimeline form={form} deadlines={deadlines} />}
        </Group>
        <div className="sticky bottom-14 z-10 space-y-3 border-t border-[color:var(--border)] bg-[color:var(--background)] py-4 lg:bottom-0">
          {error && <p role="alert" className="text-sm font-medium text-[color:var(--danger)]">{error}</p>}
          {uploading && <p className="text-sm font-medium text-[color:var(--muted-foreground)]">{SAVE_BLOCKED}</p>}
          <div className="flex justify-end gap-3">
            <ButtonLink href={href} variant="secondary">Descartar cambios</ButtonLink>
            <Button type="submit" disabled={busy || uploading}>{busy && <Loader2 className="animate-spin" aria-hidden />} Guardar cambios</Button>
          </div>
        </div>
      </form>
      {spotlight.dialog}
      {changes && (
        <Dialog title="Cambiar las condiciones" cta="Guardar y avisar" busy={busy} error={error} onClose={() => { setChanges(null); setError(null); }} onSubmit={() => void save(true)}>
          <p className="text-sm text-[color:var(--muted-foreground)]">Ya hay participantes. {raffle.audience === 1 ? 'Avisaremos a 1 persona' : `Avisaremos a ${raffle.audience} personas`} de estos cambios. De la meta solo sabrán que bajó, no de cuánto es.</p>
          <dl className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)] text-sm">
            {changes.map((change) => (
              <div key={change.label} className="space-y-1 py-3">
                <dt className="font-semibold">{change.label}</dt>
                <dd className="[overflow-wrap:anywhere]"><span className="text-[color:var(--muted-foreground)]">Antes:</span> {change.from}</dd>
                <dd className="[overflow-wrap:anywhere]"><span className="text-[color:var(--muted-foreground)]">Después:</span> <strong>{change.to}</strong></dd>
              </div>
            ))}
          </dl>
        </Dialog>
      )}
      <aside className="lg:sticky lg:top-20 lg:self-start"><RafflePreview form={form} /></aside>
    </div>
  );
}
