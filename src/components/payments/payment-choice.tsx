'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Loader2 } from 'lucide-react';
import type { PurchaseResult } from '../../lib/actions/purchases';
import { formatPrice, plural } from '../../lib/format';
import type { Purchase } from '../../lib/payments/purchase';
import type { PaymentMethod } from '../../lib/payments/types';
import { cn } from '../../lib/utils';
import { TicketNumbers } from '../app/ticket-numbers';
import { Button, ButtonLink } from '../ui/kit';

const BALANCE = 'balance';
const money = (cents: number) => formatPrice(cents / 100);
export type Paid = { purchase: Purchase; numbers: string[]; balanceCents: number };

/**
 * Con qué se paga: saldo o un método manual. El identificador del intento se mantiene mientras no haya respuesta:
 * un doble toque o una conexión perdida devuelven la misma compra en lugar de cobrar otra.
 */
export function usePayment({ methods, balanceCents, totalCents, start }: {
  methods: PaymentMethod[]; /** `null`: no se puede pagar con saldo */ balanceCents: number | null; totalCents: number;
  start: (how: { paymentMethodId?: string; balanceAttempt?: string }) => Promise<PurchaseResult>;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paid, setPaid] = useState<Paid | null>(null);
  const enough = balanceCents !== null && balanceCents > 0 && balanceCents >= totalCents;
  // Lo elegido vale mientras alcance; si no, vuelve al primer método
  const choice = picked === BALANCE && !enough ? null : picked;
  const selected = choice ?? (enough ? BALANCE : methods[0]?.id ?? '');
  const withBalance = selected === BALANCE;

  const submit = async (onStarted: (purchase: Purchase, existing: boolean) => void) => {
    setError(null);
    setSubmitting(true);
    const id = attempt ?? crypto.randomUUID();
    if (withBalance) setAttempt(id);
    const result = await start(withBalance ? { balanceAttempt: id } : { paymentMethodId: selected })
      .catch(() => ({ success: false, error: withBalance ? 'No hay conexión. Vuelve a intentarlo: no te cobraremos dos veces.' : 'No hay conexión. Vuelve a intentarlo.', offline: true }) as PurchaseResult & { offline?: boolean });
    setSubmitting(false);
    if (!('offline' in result)) setAttempt(null);
    if (!result.success || !result.purchase) return setError(result.error ?? 'No pudimos registrar tu compra.');
    if (result.paid) return setPaid({ purchase: result.purchase, ...result.paid });
    onStarted(result.purchase, Boolean(result.existing));
  };

  return { methods, balanceCents, totalCents, enough, selected, setPicked, withBalance, submitting, error, paid, submit };
}

type Payment = ReturnType<typeof usePayment>;

/** Opciones de pago. Con un solo método y sin saldo no hay nada que elegir. */
export function PaymentOptions({ payment, name }: { payment: Payment; name: string }) {
  const { methods, balanceCents, totalCents, enough, selected, setPicked } = payment;
  if (balanceCents === null && methods.length <= 1) return null;
  const row = (active: boolean) => cn('flex items-center gap-3 rounded-xl border p-3 text-sm', active ? 'border-[color:var(--accent)] bg-[color:var(--accent-soft)]' : 'border-[color:var(--border)]');
  const radio = 'size-4 shrink-0 accent-[color:var(--accent)]';
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold">¿Cómo quieres pagar?</legend>
      {balanceCents !== null && (
        <div className={row(selected === BALANCE)}>
          <label className={cn('flex flex-1 items-center gap-3', enough ? 'cursor-pointer' : 'text-[color:var(--muted-foreground)]')}>
            <input type="radio" name={name} checked={selected === BALANCE} disabled={!enough} onChange={() => setPicked(BALANCE)} className={radio} />
            <span>
              <span className="block font-semibold">Mi saldo: {money(balanceCents)}</span>
              <span className="text-xs text-[color:var(--muted-foreground)]">{enough ? 'Al instante, sin comprobante.' : `Te faltan ${money(totalCents - balanceCents)}.`}</span>
            </span>
          </label>
          {!enough && <Link href="/app/saldo" className="inline-flex min-h-11 items-center font-semibold underline">Recargar</Link>}
        </div>
      )}
      {methods.map((item) => (
        <label key={item.id} className={cn('cursor-pointer', row(item.id === selected))}>
          <input type="radio" name={name} value={item.id} checked={item.id === selected} onChange={() => setPicked(item.id)} className={radio} />
          <span>
            <span className="block font-semibold">{item.name}</span>
            <span className="text-xs text-[color:var(--muted-foreground)]">{item.description || (balanceCents !== null ? 'Subes el comprobante y lo revisamos.' : '')}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** Botón final: dice cuánto se cobra y qué pasa después */
export function PaymentButton({ payment, onStarted }: { payment: Payment; onStarted: (purchase: Purchase, existing: boolean) => void }) {
  const { withBalance, balanceCents, totalCents, submitting, error, submit } = payment;
  return (
    <>
      {error && <p role="alert" className="text-sm font-medium text-[color:var(--danger)]">{error}</p>}
      <Button size="lg" block onClick={() => void submit(onStarted)} disabled={submitting}>{submitting && <Loader2 className="animate-spin" aria-hidden />} {withBalance ? `Pagar ${money(totalCents)} con mi saldo` : 'Continuar al pago'}</Button>
      <p className="text-xs text-[color:var(--muted-foreground)]">{withBalance ? `Te quedarán ${money(balanceCents! - totalCents)} de saldo.` : 'Guardamos tu compra y te mostramos la cuenta para transferir.'}</p>
    </>
  );
}

/** Compra pagada con saldo: ya está todo entregado */
export function PaidResult({ paid, onDone }: { paid: Paid; onDone?: () => void }) {
  const { purchase, numbers, balanceCents } = paid;
  return (
    <div className="space-y-5">
      <div className="space-y-2 text-center" role="status">
        <CheckCircle2 className="mx-auto size-12 text-[color:var(--success)]" aria-hidden />
        <h3 className="text-lg font-bold">{numbers.length > 0 ? `Ya tienes ${plural(numbers.length, 'boleto')}` : 'Tu plan está pagado'}</h3>
        <p className="text-sm text-[color:var(--muted-foreground)]">Pagaste {formatPrice(purchase.amount, purchase.currency)} con tu saldo. Te quedan {money(balanceCents)}.</p>
      </div>
      {numbers.length > 0 && <TicketNumbers tickets={numbers.map((number) => ({ number }))} />}
      {onDone ? <Button block onClick={onDone}>Entendido</Button> : <ButtonLink href="/app/boletos" block>Ver mis boletos</ButtonLink>}
    </div>
  );
}
