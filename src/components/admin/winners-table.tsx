'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Ban, Camera, CheckCircle2, Download, Mail, MessageSquare, Phone, PhoneCall, Trophy } from 'lucide-react';
import { markWinnerDelivered, registerContact, setWinnerTestimonial } from '../../lib/actions/admin';
import { disqualifyWinner, registerAcceptance } from '../../lib/actions/prizes';
import { uploadFile } from '../../lib/upload-client';
import { useToast } from '../../hooks/use-toast';
import { CONTACT_RESULTS, OWN_PRIZE, type ContactResult } from '../../lib/raffle/contact';
import { FORFEIT_REASONS, formatDateTime, winnerNextStep, winnerStage } from '../../lib/raffle/labels';
import type { WinnersPage, WinnerRow } from '../../lib/queries/operations';
import { ListFilters } from '../ops/list-filters';
import { Pager } from '../ops/pager';
import { Dialog } from '../ui/dialog';
import { Badge, Button, Card, EmptyState, Field, buttonStyles, inputStyles } from '../ui/kit';
import { plural } from '@/lib/format';

type Action = 'contacted' | 'accepted' | 'delivered' | 'testimonial' | 'disqualify';

const ACTION_TITLE: Record<Action, string> = {
  contacted: 'Registrar contacto',
  accepted: 'Registrar que aceptó',
  delivered: 'Registrar entrega',
  testimonial: 'Testimonio del ganador',
  disqualify: 'Descalificar ganador',
};

const DONE: Record<Action, (name: string) => string> = {
  contacted: (name) => `Contacto con ${name} registrado.`,
  accepted: (name) => `${name} aceptó el premio. Coordina la entrega.`,
  delivered: (name) => `Premio de ${name} entregado.`,
  testimonial: (name) => `Testimonio de ${name} guardado.`,
  disqualify: (name) => `${name} perdió el puesto.`,
};

const CONTACT_HINT: Record<ContactResult, string> = {
  spoke: 'Ya sabe que ganó. El plazo para aceptar sigue corriendo.',
  no_answer: 'Cuenta como intento. Seguirá en tus pendientes.',
  wrong_number: 'Cuenta como intento. Prueba por correo.',
};

type Props = {
  data: WinnersPage;
  currentUserId: string;
  state: string;
  params: Record<string, string | undefined>;
  /** Sorteo al que se limita la descarga */
  exportRaffleId?: string;
  canDisqualify?: boolean;
  /** La lista muestra solo a la persona pedida en la dirección */
  single?: boolean;
  /** Dentro de la ficha de un sorteo no se repite su título */
  inRaffle?: boolean;
};

/** Seguimiento de ganadores: contacto, entrega con foto y testimonio autorizado */
export function WinnersTable({ data, currentUserId, state, params, exportRaffleId, canDisqualify = false, single = false, inRaffle = false }: Props) {
  const router = useRouter();
  const { showToast } = useToast();
  const [selected, setSelected] = useState<WinnerRow | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [notes, setNotes] = useState('');
  const [contact, setContact] = useState<ContactResult | null>(null);
  const [testimonial, setTestimonial] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openAction = (winner: WinnerRow, next: Action) => {
    setSelected(winner);
    setAction(next);
    setNotes(next === 'delivered' ? (winner.notes ?? '') : '');
    setContact(null);
    setTestimonial(winner.testimonial ?? '');
    setPhoto(null);
    setError(null);
  };

  const submit = async () => {
    if (!selected || !action) return;
    if (action === 'contacted' && !contact) return setError('Elige qué pasó.');
    setBusy(true);
    setError(null);
    try {
      let result: { error?: string | null };
      if (action === 'contacted') {
        result = await registerContact(selected.id, contact!, notes || null);
      } else if (action === 'accepted') {
        result = await registerAcceptance(selected.id, notes);
      } else if (action === 'disqualify') {
        result = await disqualifyWinner(selected.id, notes);
      } else if (action === 'delivered') {
        const photoUrl = photo ? await uploadFile(photo, 'winners-photos') : selected.delivery_photo_url;
        result = await markWinnerDelivered(selected.id, notes || null, photoUrl);
      } else {
        result = await setWinnerTestimonial(selected.id, testimonial);
      }
      if (result.error) {
        setError(result.error);
        return;
      }
      showToast({ type: 'success', description: action === 'contacted' && contact !== 'spoke' ? `Intento con ${selected.profiles.full_name} registrado.` : DONE[action](selected.profiles.full_name) });
      setAction(null);
      setSelected(null);
      router.refresh();
    } catch (error) {
      setError(error instanceof Error && error.message ? error.message : 'No se pudo guardar. Vuelve a intentarlo.');
    } finally {
      setBusy(false);
    }
  };

  const query = new URLSearchParams();
  for (const [key, value] of Object.entries({ sorteo: exportRaffleId, estado: state, q: params.q })) if (value) query.set(key, value);

  return (
    <div className="space-y-5">
      {single ? (
        <p className="text-sm"><Link href={`?${new URLSearchParams(params.ver ? { ver: params.ver } : {})}`} className="inline-flex min-h-11 items-center font-semibold underline">Ver todos los ganadores</Link></p>
      ) : (
        <ListFilters
          label="Situación del premio"
          options={[
            { value: 'open', label: 'Por resolver', count: data.counts.open },
            { value: 'accepted', label: 'Por entregar', count: data.counts.accepted },
            { value: 'delivered', label: 'Entregados', count: data.counts.delivered },
            { value: 'forfeited', label: 'Perdieron el puesto', count: data.counts.forfeited },
            { value: 'all', label: 'Todos', count: data.counts.all },
          ]}
          value={state}
          params={params}
          search="Nombre, correo o boleto"
        />
      )}

      {data.rows.length === 0 ? (
        <EmptyState icon={Trophy} title={single ? 'Este ganador ya no está disponible' : state === 'open' ? 'No hay premios por resolver' : 'No hay ganadores en esta vista'} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {data.rows.map((winner) => {
            const status = winnerStage(winner);
            const own = winner.user_id === currentUserId;
            const awaiting = winner.status === 'pending_contact' || winner.status === 'contacted';
            const open = awaiting || winner.status === 'accepted';
            return (
              <Card key={winner.id} className="flex flex-col gap-4 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    {!inRaffle && <p className="text-xs text-[color:var(--muted-foreground)]">{winner.raffles.title}</p>}
                    <p className="font-bold">{winner.prize_position}° lugar · {winner.profiles.full_name}</p>
                    <p className="font-mono text-sm text-[color:var(--muted-foreground)]">Boleto #{winner.raffle_entries?.ticket_number ?? '—'}{winner.replaces_id && ' · suplente'}</p>
                  </div>
                  <Badge tone={status.tone}>{status.label}</Badge>
                </div>
                {winnerNextStep(winner) && !own && <p className="font-semibold">{winnerNextStep(winner)}</p>}
                <div className="flex flex-col gap-1 text-sm">
                  {winner.profiles.phone_number && (
                    <a href={`tel:${winner.profiles.phone_number.replace(/\s/g, '')}`} className="inline-flex items-center gap-2 hover:text-[color:var(--accent-text)]"><Phone className="size-4" aria-hidden /> {winner.profiles.phone_number}</a>
                  )}
                  {winner.profiles.email && (
                    <a href={`mailto:${winner.profiles.email}`} className="inline-flex items-center gap-2 break-all hover:text-[color:var(--accent-text)]"><Mail className="size-4 shrink-0" aria-hidden /> {winner.profiles.email}</a>
                  )}
                  <p className="text-xs text-[color:var(--muted-foreground)]">
                    {plural(winner.contact_attempts ?? 0, 'intento')} de contacto
                    {winner.contacted_at && ` · hablamos ${formatDateTime(winner.contacted_at)}`}
                    {winner.delivered_at && ` · entregado ${formatDateTime(winner.delivered_at)}`}
                  </p>
                  {awaiting && winner.claim_deadline && <p className="font-semibold">Debe aceptar antes del {formatDateTime(winner.claim_deadline)}</p>}
                  {winner.accepted_at && <p className="text-xs text-[color:var(--muted-foreground)]">Aceptó el {formatDateTime(winner.accepted_at)}</p>}
                  {winner.forfeited_at && <p className="text-xs text-[color:var(--muted-foreground)]">{FORFEIT_REASONS[winner.forfeit_reason ?? '']} · {formatDateTime(winner.forfeited_at)}{winner.forfeit_detail && ` · ${winner.forfeit_detail}`}</p>}
                  {winner.notes && <p className="rounded-lg bg-[color:var(--muted)] p-2 text-xs">{winner.notes}</p>}
                  {winner.contacts.length > 0 && (
                    <details className="text-xs">
                      <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold underline">Ver intentos de contacto</summary>
                      <ul className="space-y-2">
                        {winner.contacts.map((row) => (
                          <li key={row.id} className="[overflow-wrap:anywhere]"><strong>{CONTACT_RESULTS[row.result as ContactResult]}</strong> · {formatDateTime(row.created_at)} · {row.actor.full_name}{row.note && <span className="block text-[color:var(--muted-foreground)]">{row.note}</span>}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
                {winner.delivery_photo_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={winner.delivery_photo_url} alt={`Entrega del premio a ${winner.profiles.full_name}`} className="h-40 w-full rounded-xl object-cover" />
                )}
                {own && winner.status !== 'forfeited' ? <p className="mt-auto border-t border-[color:var(--border)] pt-3 text-sm">{OWN_PRIZE}</p> : <div className="mt-auto flex flex-wrap gap-1 border-t border-[color:var(--border)] pt-3">
                  {open && <Button variant={winner.status === 'pending_contact' ? 'primary' : 'ghost'} onClick={() => openAction(winner, 'contacted')}><PhoneCall aria-hidden /> Registrar contacto</Button>}
                  {awaiting && <Button variant={winner.status === 'contacted' ? 'primary' : 'ghost'} onClick={() => openAction(winner, 'accepted')}><CheckCircle2 aria-hidden /> Registrar que aceptó</Button>}
                  {winner.status === 'accepted' && <Button onClick={() => openAction(winner, 'delivered')}><CheckCircle2 aria-hidden /> Marcar entregado</Button>}
                  {winner.status === 'prize_delivered' && <Button variant="ghost" className="px-3" onClick={() => openAction(winner, 'testimonial')}><MessageSquare aria-hidden /> Testimonio</Button>}
                  {open && canDisqualify && <Button variant="ghost" className="px-3" onClick={() => openAction(winner, 'disqualify')}><Ban aria-hidden /> Descalificar</Button>}
                </div>}
              </Card>
            );
          })}
        </div>
      )}

      {!single && data.total > 0 && (
        <div className="flex flex-wrap items-center gap-3 [&>nav]:flex-1">
          <Pager page={data.page} pages={data.pages} total={data.total} params={{ ...params, estado: state }} noun={['ganador', 'ganadores']} />
          <a href={`/api/reportes/ganadores?${query}`} className={buttonStyles({ variant: 'secondary' })}><Download aria-hidden /> Descargar CSV</a>
        </div>
      )}

      {selected && action && (
        <Dialog title={ACTION_TITLE[action]} cta={action === 'disqualify' ? 'Descalificar' : 'Guardar'} danger={action === 'disqualify'} busy={busy} error={error} onClose={() => setAction(null)} onSubmit={submit}>
          <p className="text-sm text-[color:var(--muted-foreground)]">{selected.profiles.full_name} · {selected.raffles.title}</p>

          {action === 'contacted' && (
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-semibold">¿Qué pasó?</legend>
              {(Object.keys(CONTACT_RESULTS) as ContactResult[]).map((value) => (
                <label key={value} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-[color:var(--border)] p-3 text-sm has-[:checked]:border-[color:var(--accent)]">
                  <input type="radio" name="w-contact" value={value} checked={contact === value} onChange={() => setContact(value)} className="mt-1" />
                  <span><strong className="block">{CONTACT_RESULTS[value]}</strong><span className="text-[color:var(--muted-foreground)]">{CONTACT_HINT[value]}</span></span>
                </label>
              ))}
            </fieldset>
          )}

          {action === 'testimonial' ? (
            <Field label="Testimonio (solo con autorización del ganador)" htmlFor="w-testimonial" hint="Se muestra en la página pública. Déjalo vacío para quitarlo.">
              <textarea id="w-testimonial" rows={4} maxLength={600} className={inputStyles} value={testimonial} onChange={(e) => setTestimonial(e.target.value)} />
            </Field>
          ) : (
            <Field
              label={action === 'disqualify' ? 'Causa según las bases' : action === 'accepted' ? '¿Cómo y cuándo aceptó?' : action === 'contacted' ? 'Nota para el equipo (opcional)' : 'Notas internas'}
              htmlFor="w-notes"
              hint={action === 'disqualify' ? 'El premio pasa al suplente y no se puede deshacer. El público verá solo «Descalificado»; la causa queda en la auditoría.' : undefined}
            >
              <textarea id="w-notes" rows={3} maxLength={1000} className={inputStyles} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={{ contacted: 'Ej.: prefiere que la llamen por la tarde', accepted: 'Ej.: aceptó por teléfono el martes a las 10:00', delivered: 'Ej.: entregado en oficina, verificó cédula', disqualify: 'Ej.: la cédula no corresponde a la persona' }[action]} />
            </Field>
          )}

          {action === 'delivered' && (
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed border-[color:var(--border-strong)] p-4 text-sm hover:border-[color:var(--accent)]">
              <Camera className="size-5 text-[color:var(--accent-text)]" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{photo ? photo.name : 'Foto de la entrega (opcional, con autorización)'}</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
            </label>
          )}
        </Dialog>
      )}
    </div>
  );
}
