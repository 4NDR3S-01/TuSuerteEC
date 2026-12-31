'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, BellOff, CalendarClock, Eye, EyeOff, ExternalLink, Pencil, Plus, Radio, Trash2, } from 'lucide-react';
import {
  createLiveEvent,
  deleteLiveEvent,
  setLiveEventAlert,
  setLiveEventStatus,
  setLiveEventVisibility,
  updateLiveEvent,
  type LiveEventInput,
} from '../../lib/actions/admin';
import { useToast } from '../../hooks/use-toast';
import { orOffline } from '../../lib/offline';
import { formatDateTime } from '../../lib/raffle/labels';
import { fromLocalInput, toLocalInput } from '../../lib/datetime-input';
import { Badge, Button, Card, EmptyState, Field, Input, SectionHeader, inputStyles } from '../ui/kit';
import { Dialog } from '../ui/dialog';

type LiveEvent = {
  id: string;
  title: string;
  description: string | null;
  start_at: string;
  countdown_start_at: string | null;
  stream_url: string | null;
  raffle_id: string | null;
  status: string;
  is_visible: boolean;
  show_as_alert: boolean;
  raffles?: { id: string; title: string } | null;
};

type Props = {
  initialEvents: LiveEvent[];
  totalCount?: number;
  availableRaffles: Array<{ id: string; title: string }>;
};

const STATUS: Record<string, { label: string; tone: 'info' | 'danger' | 'success' | 'neutral' }> = {
  scheduled: { label: 'Programado', tone: 'info' },
  live: { label: 'En vivo', tone: 'danger' },
  completed: { label: 'Finalizado', tone: 'success' },
  canceled: { label: 'Cancelado', tone: 'neutral' },
};

type FormState = { title: string; description: string; start_at: string; countdown_start_at: string; stream_url: string; raffle_id: string; is_visible: boolean };

const EMPTY: FormState = { title: '', description: '', start_at: '', countdown_start_at: '', stream_url: '', raffle_id: '', is_visible: true };

/** Eventos y transmisiones en vivo (staff y admin). Uno de ellos puede mostrarse como barra de aviso en el sitio. */
export function LiveEventsTableWrapper({ initialEvents, availableRaffles }: Props) {
  const router = useRouter();
  const { showToast } = useToast();
  const [editing, setEditing] = useState<LiveEvent | 'new' | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<LiveEvent | null>(null);
  const [confirmEnd, setConfirmEnd] = useState<LiveEvent | null>(null);
  /** Evento que pasará a la barra de aviso en lugar de otro */
  const [confirmAlert, setConfirmAlert] = useState<LiveEvent | null>(null);
  const alerting = initialEvents.find((event) => event.show_as_alert && ['scheduled', 'live'].includes(event.status));

  const run = async (key: string, fn: () => Promise<{ error: string | null }>, message: string) => {
    setBusy(key);
    const result = await orOffline(fn());
    setBusy(null);
    if (result.error) {
      showToast({ type: 'error', description: result.error });
      return false;
    }
    showToast({ type: 'success', description: message });
    router.refresh();
    return true;
  };

  const open = (event: LiveEvent | 'new') => {
    setEditing(event);
    setError(null);
    setForm(
      event === 'new'
        ? EMPTY
        : {
            title: event.title,
            description: event.description ?? '',
            start_at: toLocalInput(event.start_at),
            countdown_start_at: toLocalInput(event.countdown_start_at),
            stream_url: event.stream_url ?? '',
            raffle_id: event.raffle_id ?? '',
            is_visible: event.is_visible,
          },
    );
  };

  const save = async () => {
    setBusy('save');
    setError(null);
    const input: LiveEventInput = {
      title: form.title,
      description: form.description || null,
      start_at: fromLocalInput(form.start_at) ?? '',
      countdown_start_at: fromLocalInput(form.countdown_start_at),
      stream_url: form.stream_url || null,
      raffle_id: form.raffle_id || null,
      is_visible: form.is_visible,
    };
    const editingEvent = editing && editing !== 'new' ? editing : null;
    const result = await orOffline(editingEvent ? updateLiveEvent(editingEvent.id, input) : createLiveEvent(input));
    setBusy(null);
    if (result.error) return setError(result.error);
    showToast({ type: 'success', description: editingEvent ? 'Evento actualizado.' : 'Evento creado.' });
    setEditing(null);
    router.refresh();
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        as="h1"
        title="Eventos en vivo"
        description="Programa transmisiones de sorteos. Activa la barra de aviso para que aparezca en todo el sitio."
        action={<Button onClick={() => open('new')}><Plus aria-hidden /> Nuevo evento</Button>}
      />

      {initialEvents.length === 0 ? (
        <EmptyState icon={Radio} title="No hay eventos" description="Crea un evento para anunciar la transmisión de un sorteo." />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {initialEvents.map((event) => {
            const status = STATUS[event.status] ?? STATUS.scheduled;
            const finished = event.status === 'completed' || event.status === 'canceled';
            return (
              <Card key={event.id} className="flex flex-col gap-3 p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={status.tone}>{event.status === 'live' && <Radio aria-hidden />}{status.label}</Badge>
                  {!event.is_visible && <Badge><EyeOff aria-hidden /> Oculto</Badge>}
                  {event.show_as_alert && <Badge tone="accent"><Bell aria-hidden /> Barra de aviso</Badge>}
                </div>
                <div>
                  <p className="font-bold">{event.title}</p>
                  {event.description && <p className="text-sm text-[color:var(--muted-foreground)]">{event.description}</p>}
                </div>
                <p className="flex items-center gap-2 text-sm"><CalendarClock className="size-4 text-[color:var(--accent-text)]" aria-hidden /> {formatDateTime(event.start_at)}</p>
                {event.raffles && <p className="text-sm text-[color:var(--muted-foreground)]">Sorteo: {event.raffles.title}</p>}
                {event.stream_url && (
                  <a href={event.stream_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 break-all text-sm font-semibold text-[color:var(--accent-text)] hover:underline">
                    <ExternalLink className="size-4 shrink-0" aria-hidden /> Enlace de la transmisión
                  </a>
                )}
                <div className="mt-auto flex flex-wrap gap-1 border-t border-[color:var(--border)] pt-3">
                  {event.status === 'scheduled' && (
                    <Button size="sm" variant="ghost" disabled={busy === event.id} onClick={() => run(event.id, () => setLiveEventStatus(event.id, 'live'), 'El evento está en vivo.')}><Radio aria-hidden /> Iniciar</Button>
                  )}
                  {event.status === 'live' && (
                    <Button size="sm" variant="ghost" disabled={busy === event.id} onClick={() => setConfirmEnd(event)}>Finalizar</Button>
                  )}
                  {!finished && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy === event.id || !event.is_visible}
                      title={event.is_visible ? undefined : 'Haz visible el evento para usar la barra de aviso'}
                      onClick={() => !event.show_as_alert && alerting ? setConfirmAlert(event) : run(event.id, () => setLiveEventAlert(event.id, !event.show_as_alert), event.show_as_alert ? 'Barra de aviso desactivada.' : 'Barra de aviso activada.')}
                    >
                      {event.show_as_alert ? <BellOff aria-hidden /> : <Bell aria-hidden />} {event.show_as_alert ? 'Quitar aviso' : 'Mostrar aviso'}
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" disabled={busy === event.id} onClick={() => run(event.id, () => setLiveEventVisibility(event.id, !event.is_visible), event.is_visible ? 'Evento oculto.' : 'Evento visible.')} aria-label={event.is_visible ? 'Ocultar' : 'Mostrar'}>
                    {event.is_visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => open(event)} aria-label={`Editar ${event.title}`}><Pencil aria-hidden /></Button>
                  {event.status === 'scheduled' && (
                    <Button size="sm" variant="ghost" disabled={busy === event.id} onClick={() => setConfirmEnd(event)}>Cancelar evento</Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(event)} aria-label={`Eliminar ${event.title}`}><Trash2 aria-hidden /></Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {confirmAlert && (
        <Dialog title="Ya hay un aviso en el sitio" cta="Reemplazar" busy={busy === 'alert'} onClose={() => setConfirmAlert(null)} onSubmit={async () => { if (await run('alert', () => setLiveEventAlert(confirmAlert.id, true, alerting?.id), 'Barra de aviso activada.')) setConfirmAlert(null); }}>
          <p className="text-sm">Ahora se anuncia «{alerting?.title}» y solo puede haber uno. ¿Quieres mostrar «{confirmAlert.title}» en su lugar?</p>
        </Dialog>
      )}

      {confirmEnd && (
        <Dialog
          title={confirmEnd.status === 'live' ? 'Finalizar la transmisión' : 'Cancelar el evento'}
          cta={confirmEnd.status === 'live' ? 'Finalizar' : 'Cancelar el evento'}
          danger={confirmEnd.status !== 'live'}
          busy={busy === 'end'}
          onClose={() => setConfirmEnd(null)}
          onSubmit={async () => { if (await run('end', () => setLiveEventStatus(confirmEnd.id, confirmEnd.status === 'live' ? 'completed' : 'canceled'), confirmEnd.status === 'live' ? 'Evento finalizado.' : 'Evento cancelado.')) setConfirmEnd(null); }}
        >
          <p className="font-semibold">{confirmEnd.title}</p>
          <p className="text-sm text-[color:var(--muted-foreground)]">No se puede volver atrás: para anunciarlo otra vez tendrás que crear un evento nuevo.{confirmEnd.raffles && ' El sorteo relacionado no cambia.'}</p>
        </Dialog>
      )}

      {confirmDelete && (
        <Dialog title={`Eliminar ${confirmDelete.title}`} cta="Eliminar la transmisión" danger busy={busy === 'delete'} onClose={() => setConfirmDelete(null)} onSubmit={async () => { if (await run('delete', () => deleteLiveEvent(confirmDelete.id), 'Evento eliminado.')) setConfirmDelete(null); }}>
          <p className="text-sm text-[color:var(--muted-foreground)]">El evento desaparecerá del sitio. Esta acción no se puede deshacer.</p>
        </Dialog>
      )}

      {editing && (
        <Dialog side title={editing === 'new' ? 'Nueva transmisión' : 'Editar transmisión'} cta={editing === 'new' ? 'Crear transmisión' : 'Guardar cambios'} busy={busy === 'save'} error={error} onClose={() => setEditing(null)} onSubmit={save}>
          <div className="space-y-4">
              <Field label="Título" htmlFor="ev-title" required><Input id="ev-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={120} /></Field>
              <Field label="Descripción" htmlFor="ev-desc"><textarea id="ev-desc" rows={3} className={inputStyles} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={1000} /></Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Inicio" htmlFor="ev-start" required><Input id="ev-start" type="datetime-local" value={form.start_at} onChange={(e) => setForm({ ...form, start_at: e.target.value })} /></Field>
                <Field label="Inicio de la cuenta regresiva" htmlFor="ev-countdown" hint="Opcional; por defecto 24 h antes"><Input id="ev-countdown" type="datetime-local" value={form.countdown_start_at} onChange={(e) => setForm({ ...form, countdown_start_at: e.target.value })} /></Field>
              </div>
              <Field label="Enlace de la transmisión" htmlFor="ev-url" hint="YouTube, Facebook, Instagram…"><Input id="ev-url" type="url" value={form.stream_url} onChange={(e) => setForm({ ...form, stream_url: e.target.value })} placeholder="https://" /></Field>
              <Field label="Sorteo relacionado" htmlFor="ev-raffle">
                <select id="ev-raffle" className={inputStyles} value={form.raffle_id} onChange={(e) => setForm({ ...form, raffle_id: e.target.value })}>
                  <option value="">Ninguno</option>
                  {availableRaffles.map((raffle) => <option key={raffle.id} value={raffle.id}>{raffle.title}</option>)}
                </select>
              </Field>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.is_visible} onChange={(e) => setForm({ ...form, is_visible: e.target.checked })} className="size-4 accent-[color:var(--accent)]" /> Visible en el sitio</label>
            </div>
        </Dialog>
      )}
    </div>
  );
}
