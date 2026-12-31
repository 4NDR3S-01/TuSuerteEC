'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronDown } from 'lucide-react';
import { deleteRaffle, setRaffleStatus } from '../../../lib/actions/admin';
import type { RaffleAction } from '../../../lib/queries/raffle-detail';
import { quoted } from '../../../lib/raffle/featured-text';
import { useToast } from '../../../hooks/use-toast';
import { cn } from '../../../lib/utils';
import { RaffleControlDialog, type ControlledRaffle, type RaffleControl } from '../raffle-control-dialog';
import { Dialog } from '../../ui/dialog';
import { Button, Notice } from '../../ui/kit';

type StatusAction = 'publish' | 'draft' | 'delete';
type Props = { raffle: ControlledRaffle; actions: RaffleAction[] };

const CONFIRM: Record<StatusAction, { title: string; body: string; cta: string; done: string }> = {
  publish: {
    title: 'Publicar sorteo',
    body: 'Será visible y aceptará participaciones. Quienes tienen un plan activo se inscriben solos si la modalidad lo permite. Cuando haya participantes, el premio, el precio y la modalidad ya no se podrán cambiar. El sistema cerrará, revisará la meta y sorteará en las fechas indicadas.',
    cta: 'Publicar',
    done: 'Sorteo publicado.',
  },
  draft: { title: 'Volver a borrador', body: 'Dejará de ser visible hasta que lo publiques otra vez.', cta: 'Volver a borrador', done: 'El sorteo volvió a borrador.' },
  delete: { title: 'Eliminar sorteo', body: 'Se elimina este borrador. No se puede deshacer.', cta: 'Eliminar', done: 'Sorteo eliminado.' },
};

const LABELS: Array<{ action: Exclude<RaffleAction, 'edit' | 'publish'>; label: string; danger?: boolean }> = [
  { action: 'duplicate', label: 'Duplicar' },
  { action: 'pause', label: 'Pausar' },
  { action: 'resume', label: 'Reanudar' },
  { action: 'draft', label: 'Volver a borrador' },
  { action: 'cancel', label: 'Cancelar sorteo', danger: true },
  { action: 'delete', label: 'Eliminar', danger: true },
];

type RaffleRef = Pick<ControlledRaffle, 'id' | 'title'>;

function StatusDialog({ raffle, action, replaces = [], onClose }: { raffle: RaffleRef; /** Destacados que dejarán su lugar al publicar */ replaces?: RaffleRef[]; action: StatusAction; onClose: () => void }) {
  const router = useRouter();
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const text = CONFIRM[action];

  const submit = async () => {
    setBusy(true);
    setError(null);
    const result = await (action === 'delete' ? deleteRaffle(raffle.id) : setRaffleStatus(raffle.id, action === 'publish' ? 'active' : 'draft', replaces.map(({ id }) => id)))
      .catch(() => ({ error: 'No hay conexión. Vuelve a intentarlo.' }));
    setBusy(false);
    if (result.error) return setError(result.error);
    showToast({ type: 'success', description: text.done });
    onClose();
    if (action === 'delete') router.push('/administrador/sorteos');
    else router.refresh();
  };

  return (
    <Dialog title={text.title} cta={text.cta} danger={action === 'delete'} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      <p className="font-semibold">{raffle.title}</p>
      <p className="text-sm text-[color:var(--muted-foreground)]">{text.body}</p>
      {replaces.length > 0 && <Notice tone="warning" title="Cambiará el destacado de la portada">Este sorteo ocupará el lugar de {quoted(replaces)}, porque solo puede haber uno. Si no lo quieres así, vuelve y desmarca «Mostrar como destacado en la portada» en Editar.</Notice>}
    </Dialog>
  );
}

export function PublishButton({ raffle, replaces }: { raffle: RaffleRef; replaces: RaffleRef[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Publicar</Button>
      {open && <StatusDialog raffle={raffle} action="publish" replaces={replaces} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Acciones poco frecuentes, siempre con texto. Las que no se pueden deshacer van aparte. */
export function MoreMenu({ raffle, actions }: Props) {
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<StatusAction | RaffleControl | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    const onPointer = (event: PointerEvent) => !rootRef.current?.contains(event.target as Node) && setOpen(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  const items = LABELS.filter((item) => actions.includes(item.action));
  if (items.length === 0) return null;
  const itemStyles = 'flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-medium hover:bg-[color:var(--muted)]';

  return (
    <div ref={rootRef} className="relative">
      <Button ref={buttonRef} variant="secondary" aria-expanded={open} aria-controls="raffle-more" onClick={() => setOpen((value) => !value)}>Más <ChevronDown aria-hidden /></Button>
      {open && (
        <ul id="raffle-more" className="absolute left-0 z-20 mt-2 w-56 rounded-xl border border-[color:var(--border)] bg-[color:var(--card)] p-1.5 shadow-[var(--shadow-raised)] md:left-auto md:right-0">
          {items.map((item, index) => (
            <li key={item.action} className={cn(item.danger && index > 0 && !items[index - 1].danger && 'mt-1.5 border-t border-[color:var(--border)] pt-1.5')}>
              {item.action === 'duplicate' ? (
                <Link href={`/administrador/sorteos/nuevo?copiar=${raffle.id}`} className={itemStyles}>{item.label}</Link>
              ) : (
                <button
                  type="button"
                  className={cn(itemStyles, item.danger && 'text-[color:var(--danger)]')}
                  onClick={() => {
                    setOpen(false);
                    // El foco vuelve a «Más» cuando se cierre la ventana
                    buttonRef.current?.focus();
                    setDialog(item.action as StatusAction | RaffleControl);
                  }}
                >
                  {item.label}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {(dialog === 'pause' || dialog === 'resume' || dialog === 'cancel') && <RaffleControlDialog raffle={raffle} control={dialog} onClose={() => setDialog(null)} />}
      {(dialog === 'draft' || dialog === 'delete') && <StatusDialog raffle={raffle} action={dialog} onClose={() => setDialog(null)} />}
    </div>
  );
}
