'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { cancelRaffleAction, pauseRaffle, resumeRaffle } from '../../lib/actions/raffle-control';
import { fromLocalInput, toLocalInput } from '../../lib/datetime-input';
import { datesToRenew } from '../../lib/raffle/conditions';
import { useToast } from '../../hooks/use-toast';
import { Dialog } from '../ui/dialog';
import { Field, Input, inputStyles } from '../ui/kit';

export type RaffleControl = 'cancel' | 'pause' | 'resume';

const TEXT: Record<RaffleControl, { title: string; body: string; cta: string; done: string }> = {
  cancel: {
    title: 'Cancelar sorteo',
    body: 'No se puede deshacer. Se crea una devolución por cada pago aprobado y se avisa a todos los participantes. Los pagos en revisión siguen pendientes: confirma si el dinero llegó para devolverlo.',
    cta: 'Cancelar el sorteo',
    done: 'Sorteo cancelado. Revisa las devoluciones.',
  },
  pause: {
    title: 'Pausar sorteo',
    body: 'El sistema deja de vender, cerrar y sortear hasta que lo reanudes. La página pública indicará que está en pausa, sin mostrar el motivo.',
    cta: 'Pausar',
    done: 'Sorteo en pausa.',
  },
  resume: {
    title: 'Reanudar sorteo',
    body: 'El sistema continúa desde donde quedó.',
    cta: 'Reanudar',
    done: 'Sorteo reanudado.',
  },
};

export type ControlledRaffle = { id: string; title: string; status: string; end_date: string | null; draw_date: string | null; pausedAt: string | null };

/** Propone devolverle al sorteo el tiempo que le quedaba al pausarlo */
function proposed(raffle: ControlledRaffle, key: 'end_date' | 'draw_date') {
  if (!raffle.pausedAt || !raffle[key]) return '';
  return toLocalInput(new Date(new Date(raffle[key]).getTime() + Date.now() - new Date(raffle.pausedAt).getTime()).toISOString());
}

export function RaffleControlDialog({ raffle, control, onClose }: { raffle: ControlledRaffle; control: RaffleControl; onClose: () => void }) {
  const router = useRouter();
  const { showToast } = useToast();
  const [reason, setReason] = useState('');
  const [confirmTitle, setConfirmTitle] = useState('');
  const [renew] = useState(() => (control === 'resume' ? datesToRenew(raffle, new Date()) : []));
  const [dates, setDates] = useState(() => ({ end_date: proposed(raffle, 'end_date'), draw_date: proposed(raffle, 'draw_date') }));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const text = TEXT[control];

  const submit = async () => {
    setBusy(true);
    setError(null);
    const result = await (
      control === 'cancel' ? cancelRaffleAction(raffle.id, { reason, confirmTitle })
      : control === 'pause' ? pauseRaffle(raffle.id, reason)
      : resumeRaffle(raffle.id, { end_date: fromLocalInput(dates.end_date), draw_date: fromLocalInput(dates.draw_date) })
    ).catch(() => ({ success: false, error: 'No hay conexión. Vuelve a intentarlo.' }));
    setBusy(false);
    if (!result.success) return setError(result.error ?? 'No se pudo completar.');
    showToast({ type: 'success', description: text.done });
    onClose();
    router.refresh();
  };

  return (
    <Dialog title={text.title} cta={text.cta} danger={control === 'cancel'} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      <p className="font-semibold">{raffle.title}</p>
      <p className="text-sm text-[color:var(--muted-foreground)]">{text.body}</p>
      {renew.length > 0 && (
        <>
          <p className="text-sm font-semibold">{renew.includes('end_date') ? 'La venta debía cerrar durante la pausa.' : 'El sorteo debía realizarse durante la pausa.'} Elige fechas nuevas: les avisaremos a quienes participan.</p>
          {renew.map((key) => (
            <Field key={key} label={key === 'end_date' ? 'Cierra la venta' : 'Se sortea'} htmlFor={`control-${key}`} hint="Hora de Ecuador" required>
              <Input id={`control-${key}`} type="datetime-local" value={dates[key]} onChange={(event) => setDates((prev) => ({ ...prev, [key]: event.target.value }))} />
            </Field>
          ))}
        </>
      )}
      {control !== 'resume' && (
        <Field label={control === 'cancel' ? 'Motivo (será público)' : 'Motivo (solo lo ve el equipo)'} htmlFor="control-reason" required>
          <textarea id="control-reason" value={reason} onChange={(event) => setReason(event.target.value)} minLength={10} maxLength={300} rows={3} required className={inputStyles} />
        </Field>
      )}
      {control === 'cancel' && (
        <Field label="Escribe el título del sorteo para confirmar" htmlFor="control-confirm" required>
          <Input id="control-confirm" value={confirmTitle} onChange={(event) => setConfirmTitle(event.target.value)} autoComplete="off" required />
        </Field>
      )}
    </Dialog>
  );
}
