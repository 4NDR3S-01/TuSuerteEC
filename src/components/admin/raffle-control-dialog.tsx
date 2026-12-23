'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { cancelRaffleAction, pauseRaffle, resumeRaffle } from '../../lib/actions/raffle-control';
import { useToast } from '../../hooks/use-toast';
import { Button, Field, Input, inputStyles } from '../ui/kit';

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
    body: 'El sistema continúa desde donde quedó. Si la hora del sorteo ya pasó, lo realizará en el siguiente minuto.',
    cta: 'Reanudar',
    done: 'Sorteo reanudado.',
  },
};

export function RaffleControlDialog({ raffle, control, onClose }: { raffle: { id: string; title: string; pause_reason: string | null }; control: RaffleControl; onClose: () => void }) {
  const router = useRouter();
  const { showToast } = useToast();
  const [reason, setReason] = useState('');
  const [confirmTitle, setConfirmTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const text = TEXT[control];

  const submit = async () => {
    setBusy(true);
    setError(null);
    const result =
      control === 'cancel' ? await cancelRaffleAction(raffle.id, { reason, confirmTitle })
      : control === 'pause' ? await pauseRaffle(raffle.id, reason)
      : await resumeRaffle(raffle.id);
    setBusy(false);
    if (!result.success) return setError(result.error ?? 'No se pudo completar.');
    showToast({ type: 'success', description: text.done });
    onClose();
    router.refresh();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" onClick={() => !busy && onClose()}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="control-title"
        className="max-h-full w-full max-w-md space-y-4 overflow-y-auto rounded-2xl bg-[color:var(--background)] p-6 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <h2 id="control-title" className="text-lg font-bold">{text.title}</h2>
        <p className="font-semibold">{raffle.title}</p>
        <p className="text-sm text-[color:var(--muted-foreground)]">{text.body}</p>
        {control === 'resume' && raffle.pause_reason && <p className="text-sm">Motivo de la pausa: {raffle.pause_reason}</p>}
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
        {error && <p role="alert" className="text-sm font-medium text-[color:var(--danger)]">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Volver</Button>
          <Button type="submit" variant={control === 'cancel' ? 'danger' : 'primary'} disabled={busy}>
            {busy && <Loader2 className="animate-spin" aria-hidden />} {text.cta}
          </Button>
        </div>
      </form>
    </div>
  );
}
