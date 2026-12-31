'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Clock, Loader2 } from 'lucide-react';
import { cancelPurchaseAction, submitProofAction } from '../../lib/actions/purchases';
import type { Purchase } from '../../lib/payments/purchase';
import { formatDateTime, formatPrice } from '../../lib/raffle/labels';
import { uploadFile } from '../../lib/upload-client';
import { Button, ButtonLink, Field, Input, Notice } from '../ui/kit';
import { PaymentMethodDetails } from './payment-method-details';
import { ReceiptInput } from './receipt-input';

type Props = {
  purchase: Purchase;
  /** Ya había una compra sin terminar: se muestra esa en lugar de crear otra */
  existing?: boolean;
  /** Vuelve a elegir la cantidad; descarta esta compra */
  onChange?: () => void;
  /** Sin datos para pagar: la cuenta está suspendida y solo puede avisar que ya transfirió */
  proofOnly?: boolean;
  /** Con «Entendido» en lugar del enlace a sus boletos */
  onDone?: () => void;
};

/**
 * Pasos de una compra ya registrada: datos para pagar y comprobante. Se puede salir y volver.
 * Las acciones ya devuelven la página actualizada: no hace falta refrescarla.
 */
export function PurchaseSteps({ purchase, existing = false, proofOnly = false, onChange, onDone }: Props) {
  const waiting = purchase.status === 'awaiting' && !proofOnly;
  // Vencida o rechazada: la persona ya transfirió, solo falta el comprobante
  const [step, setStep] = useState<'pay' | 'proof' | 'done'>(waiting ? 'pay' : 'proof');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [receipt, setReceipt] = useState<File | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [late, setLate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ reference?: string; receipt?: string; confirmed?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const field = (name: string) => `${name}-${purchase.id}`;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    if (moved.current) headingRef.current?.focus();
  }, [step]);
  const goTo = (next: typeof step) => {
    moved.current = true;
    setError(null);
    setStep(next);
  };

  const total = formatPrice(purchase.amount, purchase.currency);
  const { account } = purchase;
  const proofRequired = (account.type === 'manual_transfer' ? account.config?.manual?.requiresProof : account.config?.qr?.requiresProof) ?? true;
  const heading = 'text-lg font-bold outline-none';

  const change = async () => {
    setBusy(true);
    setError(null);
    const result = await cancelPurchaseAction(purchase.id).catch(() => ({ success: false, error: 'No hay conexión. Vuelve a intentarlo.' }));
    setBusy(false);
    if (!result.success) return setError(result.error ?? 'No pudimos cambiar tu compra.');
    onChange?.();
  };

  const submit = async () => {
    const found = {
      ...(reference.trim().length < 3 ? { reference: 'Ingresa el número de comprobante o de transacción.' } : {}),
      ...(proofRequired && !receipt ? { receipt: 'Adjunta la foto o el PDF del comprobante.' } : {}),
      ...(!confirmed ? { confirmed: `Confirma que pagaste ${total}.` } : {}),
    };
    setErrors(found);
    setError(null);
    const first = Object.keys(found)[0];
    if (first) return document.getElementById(field(first))?.focus();

    setBusy(true);
    try {
      const receiptUrl = receipt ? await uploadFile(receipt, 'payment-receipts') : undefined;
      const result = await submitProofAction(purchase.id, { reference: reference.trim(), receiptUrl, notes: notes.trim() || undefined });
      if (!result.success) return setError(result.error ?? 'No pudimos registrar tu comprobante.');
      setLate(Boolean(result.late));
      goTo('done');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No pudimos enviar el comprobante. Tu compra sigue guardada.');
    } finally {
      setBusy(false);
    }
  };

  if (step === 'done') {
    return (
      <div className="space-y-4 text-center">
        <CheckCircle2 className="mx-auto size-12 text-[color:var(--success)]" aria-hidden />
        <div>
          <h3 ref={headingRef} tabIndex={-1} className={heading}>{late ? 'Recibimos tu comprobante, pero la compra ya no estaba disponible' : 'Recibimos tu solicitud'}</h3>
          <p className="mt-1 text-sm text-[color:var(--muted-foreground)]">
            {late
              ? `Si confirmamos que recibimos ${total}, te lo devolvemos.`
              : `Tu pago de ${total} por ${purchase.concept} está en revisión. Te avisaremos el resultado${purchase.tickets === null ? '' : '; tus números aparecerán en «Mis boletos»'}.`}
          </p>
        </div>
        {onDone ? <Button block onClick={onDone}>Entendido</Button> : <ButtonLink href={`/app/pagos/${purchase.id}`} block>Ver mi pago</ButtonLink>}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {existing && step === 'pay' && <Notice tone="info" title="Ya tenías esta compra empezada">Termínala o cámbiala. Si ya transferiste, sube el comprobante aquí.</Notice>}

      {step === 'pay' ? (
        <>
          <div>
            <h3 ref={headingRef} tabIndex={-1} className={heading}>Transfiere {total}</h3>
            <p className="text-sm text-[color:var(--muted-foreground)]">Por {purchase.concept}.</p>
          </div>
          <Notice tone="info" icon={Clock}>
            Tu compra quedó guardada. Tienes hasta el <strong>{formatDateTime(purchase.expiresAt)}</strong> para transferir y subir el comprobante. Puedes salir y volver cuando quieras.
          </Notice>
          <PaymentMethodDetails method={account} amount={purchase.amount} currency={purchase.currency} />
          {error && <p role="alert" className="text-sm font-medium text-[color:var(--danger)]">{error}</p>}
          <Button size="lg" block onClick={() => goTo('proof')} disabled={busy}>Ya pagué, subir comprobante</Button>
          {onChange && (
            <div className="space-y-1 text-center">
              <Button variant="ghost" onClick={change} disabled={busy}>{busy && <Loader2 className="animate-spin" aria-hidden />} Cambiar mi compra</Button>
              <p className="text-xs text-[color:var(--muted-foreground)]">Solo si todavía no transferiste.</p>
            </div>
          )}
        </>
      ) : (
        <>
          <div>
            <h3 ref={headingRef} tabIndex={-1} className={heading}>{purchase.status === 'rejected' ? 'Envía el comprobante correcto' : 'Sube el comprobante'}</h3>
            <p className="text-sm text-[color:var(--muted-foreground)]">
              {total} por {purchase.concept}.{!waiting && ' No vuelvas a transferir si ya lo hiciste.'}
            </p>
          </div>
          <Field label="Número de comprobante o transacción" htmlFor={field('reference')} hint="Aparece en el comprobante de tu banco o app" error={errors.reference} required>
            <Input id={field('reference')} value={reference} onChange={(event) => setReference(event.target.value)} maxLength={60} autoComplete="off" aria-invalid={Boolean(errors.reference)} />
          </Field>
          <ReceiptInput id={field('receipt')} file={receipt} onChange={setReceipt} required={proofRequired} error={errors.receipt} />
          <Field label="Nota para el equipo" htmlFor={field('notes')} hint="Opcional, por ejemplo: pagué desde la cuenta de un familiar">
            <textarea id={field('notes')} value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} rows={2} className="w-full rounded-xl border border-[color:var(--border-strong)] bg-[color:var(--card)] px-4 py-3 text-sm" />
          </Field>
          <div>
            <label className="flex items-start gap-3 text-sm">
              <input id={field('confirmed')} type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} aria-invalid={Boolean(errors.confirmed)} className="mt-0.5 size-5 accent-[color:var(--accent)]" />
              <span>Confirmo que pagué exactamente <strong>{total}</strong> por {purchase.concept}.</span>
            </label>
            {errors.confirmed && <p role="alert" className="mt-1 text-sm font-medium text-[color:var(--danger)]">{errors.confirmed}</p>}
          </div>
          {error && <Notice tone="danger">{error}</Notice>}
          <div className="flex gap-2">
            {waiting && <Button variant="secondary" onClick={() => goTo('pay')} disabled={busy}>Atrás</Button>}
            <Button className="flex-1" onClick={submit} disabled={busy}>
              {busy && <Loader2 className="animate-spin" aria-hidden />}
              {busy ? 'Enviando…' : 'Enviar para verificación'}
            </Button>
          </div>
          <p className="text-xs text-[color:var(--muted-foreground)]">
            Al enviar aceptas las <Link href="/bases" target="_blank" className="underline">bases</Link>.{purchase.tickets !== null && ' Si el sorteo cierra antes de verificar tu pago, te devolvemos el dinero.'}
          </p>
        </>
      )}
    </div>
  );
}
