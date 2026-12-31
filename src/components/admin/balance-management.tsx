'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useToast } from '../../hooks/use-toast';
import { decideAdjustment, requestAdjustment, updateBalanceSettings } from '../../lib/actions/balance';
import { formatDate, formatPrice } from '../../lib/format';
import { parseCents } from '../../lib/payments/money';
import type { AdjustmentRow } from '../../lib/queries/balance';
import type { BalanceSettings } from '../../lib/settings';
import { Dialog } from '../ui/dialog';
import { Button, Field, Input, Notice, inputStyles } from '../ui/kit';
import { ConfirmPassword } from './confirm-password';

const money = (cents: number) => formatPrice(cents / 100);
const signed = (cents: number) => `${cents > 0 ? '+' : '−'}${money(Math.abs(cents))}`;
const OFFLINE = { success: false, error: 'No hay conexión. Vuelve a intentarlo.' };
const toText = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

/** Encender, apagar y cambiar los límites, siempre con la contraseña */
export function BalanceSettingsButton({ settings }: { settings: BalanceSettings }) {
  const router = useRouter();
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [enabled, setEnabled] = useState(settings.enabled);
  const [max, setMax] = useState(toText(settings.maxCents));
  const [min, setMin] = useState(toText(settings.minTopupCents));
  const [legal, setLegal] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const [maxCents, minTopupCents] = [parseCents(max), parseCents(min)];
    if (maxCents === null || minTopupCents === null) return setError('Escribe los montos con hasta dos decimales.');
    setBusy(true);
    setError(null);
    const result = await updateBalanceSettings({ enabled, maxCents, minTopupCents, legalConfirmed: legal }, password).catch(() => OFFLINE);
    setBusy(false);
    if (!result.success) return setError(result.error ?? 'No se pudo guardar.');
    showToast({ type: 'success', description: 'Ajustes del saldo guardados.' });
    setOpen(false);
    setPassword('');
    router.refresh();
  };

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>Ajustes del saldo</Button>
      {open && (
        <Dialog title="Ajustes del saldo" cta="Guardar" busy={busy} error={error} onClose={() => setOpen(false)} onSubmit={save}>
          <label className="flex min-h-11 items-center gap-3 font-semibold"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} className="size-5 accent-[color:var(--accent)]" /> Permitir recargas y compras con saldo</label>
          {enabled && !settings.enabled && (
            <Notice tone="warning" title="Vas a guardar dinero de otras personas">
              <label className="flex items-start gap-3"><input type="checkbox" checked={legal} onChange={(event) => setLegal(event.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[color:var(--accent)]" /> <span>Ya hice la consulta legal y las reglas del saldo están en los términos.</span></label>
            </Notice>
          )}
          {!enabled && settings.enabled && <p className="text-sm">Nadie podrá recargar ni pagar con saldo. Cada persona conserva el suyo y puede retirarlo.</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Máximo por persona ($)" htmlFor="balance-max"><Input id="balance-max" inputMode="decimal" value={max} onChange={(event) => setMax(event.target.value)} /></Field>
            <Field label="Recarga mínima ($)" htmlFor="balance-min"><Input id="balance-min" inputMode="decimal" value={min} onChange={(event) => setMin(event.target.value)} /></Field>
          </div>
          <ConfirmPassword id="balance-password" value={password} onChange={setPassword} />
        </Dialog>
      )}
    </>
  );
}

/** Pide un ajuste para una persona; lo decide alguien más */
export function AdjustBalanceButton({ userId, name, balanceCents }: { userId: string; name: string; balanceCents: number }) {
  const router = useRouter();
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cents = (parseCents(amount) ?? 0) * direction;

  const save = async () => {
    if (cents === 0) return setError('Escribe el monto, por ejemplo 5 o 12,50.');
    setBusy(true);
    setError(null);
    const result = await requestAdjustment({ userId, cents, reason }).catch(() => OFFLINE);
    setBusy(false);
    if (!result.success) return setError(result.error ?? 'No se pudo pedir el ajuste.');
    showToast({ type: 'success', description: 'Ajuste pedido. Falta que otra persona lo apruebe.' });
    setOpen(false);
    setAmount('');
    setReason('');
    router.refresh();
  };

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>Pedir un ajuste</Button>
      {open && (
        <Dialog title="Ajustar el saldo" cta="Pedir el ajuste" busy={busy} error={error} onClose={() => setOpen(false)} onSubmit={save}>
          <p className="text-sm">{name} tiene <strong>{money(balanceCents)}</strong>{cents !== 0 && balanceCents + cents >= 0 && <> y quedaría con <strong>{money(balanceCents + cents)}</strong></>}. No cambia hasta que otra persona de administración lo apruebe.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="¿Sumar o quitar?" htmlFor="adjust-direction"><select id="adjust-direction" value={direction} onChange={(event) => setDirection(Number(event.target.value) as 1 | -1)} className={inputStyles}><option value={1}>Sumar</option><option value={-1}>Quitar</option></select></Field>
            <Field label="Monto ($)" htmlFor="adjust-amount" required><Input id="adjust-amount" inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => setAmount(event.target.value)} /></Field>
          </div>
          <Field label="Motivo (lo verá la persona)" htmlFor="adjust-reason" required><textarea id="adjust-reason" value={reason} maxLength={300} rows={2} onChange={(event) => setReason(event.target.value)} className={inputStyles} /></Field>
        </Dialog>
      )}
    </>
  );
}

export function PendingAdjustments({ rows, currentUserId }: { rows: AdjustmentRow[]; currentUserId: string }) {
  const router = useRouter();
  const { showToast } = useToast();
  const [asking, setAsking] = useState<{ row: AdjustmentRow; approve: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const decide = async () => {
    setBusy(true);
    setError(null);
    const result = await decideAdjustment(asking!.row.id, asking!.approve).catch(() => OFFLINE);
    setBusy(false);
    if (!result.success) return setError(result.error ?? 'No se pudo completar.');
    showToast({ type: 'success', description: asking!.approve ? 'Ajuste aprobado. Avisamos a la persona.' : 'Ajuste rechazado.' });
    setAsking(null);
    router.refresh();
  };

  return (
    <>
      <ul className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)] text-sm">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-4 py-4">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <p className="font-semibold"><span className="tabular-nums">{signed(row.cents)}</span> para <Link href={`/administrador/personas/${row.userId}`} className="underline">{row.person}</Link></p>
              <p>{row.reason}</p>
              <p className="text-[color:var(--muted-foreground)]">Lo pidió {row.requester} el {formatDate(row.at)}. Saldo: {money(row.before)} → {money(row.before + row.cents)}.</p>
            </div>
            {row.userId === currentUserId ? <p className="text-[color:var(--muted-foreground)]">Es tu saldo: lo decide otra persona.</p> : (
              <div className="flex gap-2">
                {row.requestedBy === currentUserId ? <Button variant="secondary" onClick={() => setAsking({ row, approve: false })}>Retirar el pedido</Button> : (
                  <>
                    <Button onClick={() => setAsking({ row, approve: true })}>Aprobar</Button>
                    <Button variant="secondary" onClick={() => setAsking({ row, approve: false })}>Rechazar</Button>
                  </>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {asking && (
        <Dialog title={asking.approve ? `Aprobar el ajuste de ${signed(asking.row.cents)}` : 'Rechazar el ajuste'} cta={asking.approve ? 'Aprobar el ajuste' : 'Rechazar'} danger={!asking.approve} busy={busy} error={error} onClose={() => { setAsking(null); setError(null); }} onSubmit={decide}>
          <p className="text-sm">{asking.approve ? `El saldo de ${asking.row.person} cambia ahora y le llega un aviso con el motivo.` : 'El saldo no cambia.'}</p>
        </Dialog>
      )}
    </>
  );
}
