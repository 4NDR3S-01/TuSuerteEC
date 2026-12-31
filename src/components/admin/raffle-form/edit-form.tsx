'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { updateRaffle } from '../../../lib/actions/admin';
import { lockedFields, toRaffleInput, validateStep, type FormErrors, type RaffleFormState } from '../../../lib/raffle/form';
import { useToast } from '../../../hooks/use-toast';
import { Button, ButtonLink, Notice } from '../../ui/kit';
import { DateFields, MoneyFields, PrizeFields, focusFirstError, type SetField } from './fields';
import { SAVE_BLOCKED, usePhotoUploads, type UpdatePhotos } from './photo-fields';
import { RafflePreview, RaffleTimeline } from './preview';

type Props = {
  raffle: { id: string; status: string; version: string; hasParticipants: boolean; ticketsSold: number; ticketsOnlyGoal: boolean };
  initial: RaffleFormState;
  deadlines: { reviewHours: number; postponeDays: number; claimDays: number };
};

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="space-y-5 border-t border-[color:var(--border)] pt-6 first:border-t-0 first:pt-0">
    <h2 className="text-xl font-bold">{title}</h2>
    {children}
  </section>
);

export function RaffleEditForm({ raffle, initial, deadlines }: Props) {
  const router = useRouter();
  const { showToast } = useToast();
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<FormErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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

  const save = async () => {
    if (uploading) return setError(SAVE_BLOCKED);
    // Un sorteo antiguo puede incumplir reglas de hoy: solo se revisa lo que se está cambiando
    const datesChanged = form.end_date !== initial.end_date || form.draw_date !== initial.draw_date;
    const found = Object.fromEntries(
      Object.entries(validateStep(form, 'revisar', { reviewHours: deadlines.reviewHours, now: new Date() }))
        .filter(([key]) => !locked[key as keyof RaffleFormState] && (key === 'draw_date' ? datesChanged : form[key as keyof RaffleFormState] !== initial[key as keyof RaffleFormState])),
    ) as FormErrors;
    setErrors(found);
    if (Object.keys(found).length > 0) return requestAnimationFrame(() => focusFirstError(found));

    setBusy(true);
    setError(null);
    try {
      const result = await updateRaffle(raffle.id, { ...toRaffleInput(form), version: raffle.version });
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
          <Notice tone="info">Ya hay participantes: las fechas solo se pueden postergar, la meta solo puede bajar y los límites no se pueden reducir. Si cambias una fecha, les avisamos.</Notice>
        )}
        <Group title="Premio"><PrizeFields form={form} set={set} errors={errors} locked={locked} updatePhotos={updatePhotos} uploads={uploads} /></Group>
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
      <aside className="lg:sticky lg:top-20 lg:self-start"><RafflePreview form={form} /></aside>
    </div>
  );
}
