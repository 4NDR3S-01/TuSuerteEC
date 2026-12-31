'use client';

import { useState } from 'react';
import { correctPaymentAction } from '../../lib/actions/payment-corrections';
import { TOPUP, paidWithBalance } from '../../lib/balance/method';
import { formatPrice } from '../../lib/format';
import { parseCents } from '../../lib/payments/money';
import { receivedOf } from '../../lib/payments/received';
import type { PaymentRow } from '../../lib/queries/operations';
import { useToast } from '../../hooks/use-toast';
import { Dialog } from '../ui/dialog';
import { Button, Field, Input, inputStyles } from '../ui/kit';

type Kind = 'void' | 'amount' | 'reopen';

/** «Corregir este pago»: muestra solo lo que se puede hacer en su estado y qué cambia para la persona */
export function PaymentCorrection({ payment }: { payment: PaymentRow }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>Corregir este pago</Button>
      {open && <CorrectionDialog payment={payment} onClose={() => setOpen(false)} />}
    </>
  );
}

function CorrectionDialog({ payment, onClose }: { payment: PaymentRow; onClose: () => void }) {
  const { showToast } = useToast();
  const approved = payment.status !== 'rejected';
  const withBalance = paidWithBalance(payment);
  const topup = payment.transaction_type === TOPUP;
  const kinds: Kind[] = withBalance ? (approved ? ['void'] : ['reopen']) : approved ? ['void', 'amount'] : payment.money_received ? ['reopen', 'amount'] : ['reopen'];
  const [kind, setKind] = useState<Kind>(kinds[0]);
  const [reason, setReason] = useState('');
  const [money, setMoney] = useState<boolean | null>(paidWithBalance(payment) ? true : null);
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const received = formatPrice(receivedOf(payment) / 100, payment.currency);
  const tickets = payment._count.raffle_entries;
  const gives = topup ? 'Se quita de su saldo lo que se acreditó.' : payment.transaction_type === 'subscription' ? 'El plan que dio este pago termina hoy.' : tickets > 0 ? `Se quitan ${tickets === 1 ? 'su boleto' : `sus ${tickets} boletos`} del sorteo. Los números quedan usados.` : 'Este pago no tiene boletos en juego.';
  const TEXT: Record<Kind, { label: string; effect: string; cta: string }> = {
    void: { label: 'Anular la aprobación', effect: `${gives} Le avisaremos con el motivo que escribas.`, cta: 'Anular la aprobación' },
    amount: { label: 'Cambiar el monto recibido', effect: `Está registrado ${received}. ${topup ? 'La diferencia se suma o se quita de su saldo.' : 'Si llegó más, se crea la devolución de la diferencia; si llegó menos, se descuenta de lo que falta devolver.'}`, cta: 'Guardar el monto' },
    reopen: { label: 'Volver a revisarlo', effect: `Regresa a la lista por revisar.${payment.money_received ? ' Se cierra la devolución que no se haya pagado.' : ''}`, cta: 'Volver a revisar' },
  };

  const submit = async () => {
    setError(null);
    const receivedCents = parseCents(amount);
    if (kind === 'void' && money === null) return setError('Indica si el dinero llegó a la cuenta.');
    if (kind === 'amount' && !receivedCents) return setError('Escribe el monto que llegó, por ejemplo 12,50.');
    if (reason.trim().length < 10) return setError('Explica el motivo con al menos 10 letras.');
    setBusy(true);
    const base = { transactionId: payment.id, version: String(payment.updated_at), reason: reason.trim() };
    const result = await correctPaymentAction(kind === 'void' ? { ...base, kind, moneyReceived: money! } : kind === 'amount' ? { ...base, kind, receivedCents: receivedCents! } : { ...base, kind })
      .catch(() => ({ success: false, error: 'No hay conexión. Lo que escribiste sigue aquí: vuelve a intentarlo.', message: undefined }));
    setBusy(false);
    if (!result.success) return setError(result.error ?? 'No se pudo corregir el pago.');
    showToast({ type: 'success', description: result.message ?? 'Pago corregido.' });
    onClose();
  };

  const radio = 'size-4 shrink-0 accent-[color:var(--accent)]';
  return (
    <Dialog title="Corregir este pago" cta={TEXT[kind].cta} danger={kind === 'void'} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      <p className="text-sm">{formatPrice(payment.amount, payment.currency)} de <strong>{payment.profiles?.full_name}</strong></p>
      {kinds.length > 1 && (
        <fieldset className="space-y-1">
          <legend className="text-sm font-semibold">¿Qué quieres corregir?</legend>
          {kinds.map((option) => (
            <label key={option} className="flex min-h-11 items-center gap-3 text-sm"><input type="radio" name="correction-kind" checked={kind === option} onChange={() => setKind(option)} className={radio} /> {TEXT[option].label}</label>
          ))}
        </fieldset>
      )}
      <p className="rounded-xl bg-[color:var(--muted)] p-3 text-sm">{TEXT[kind].effect}</p>
      {kind === 'void' && withBalance && <p className="text-sm">Se pagó con saldo: {received} vuelven a su saldo ahora.</p>}
      {kind === 'void' && !withBalance && (
        <fieldset className="space-y-1">
          <legend className="text-sm font-semibold">¿El dinero llegó a la cuenta?</legend>
          <label className="flex min-h-11 items-center gap-3 text-sm"><input type="radio" name="correction-money" checked={money === true} onChange={() => setMoney(true)} className={radio} /> Sí llegó: devolver {received}</label>
          <label className="flex min-h-11 items-center gap-3 text-sm"><input type="radio" name="correction-money" checked={money === false} onChange={() => setMoney(false)} className={radio} /> No llegó</label>
        </fieldset>
      )}
      {kind === 'amount' && (
        <Field label="Monto que llegó al banco" htmlFor="correction-amount" required>
          <Input id="correction-amount" inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0,00" />
        </Field>
      )}
      <Field label={kind === 'void' ? 'Motivo (lo verá la persona)' : 'Motivo (queda en el historial)'} htmlFor="correction-reason" required>
        <textarea id="correction-reason" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} rows={3} className={inputStyles} />
      </Field>
    </Dialog>
  );
}
