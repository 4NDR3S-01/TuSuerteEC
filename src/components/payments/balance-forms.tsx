'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { useToast } from '../../hooks/use-toast';
import { requestWithdrawal } from '../../lib/actions/balance';
import { startTopupAction, type PurchaseResult } from '../../lib/actions/purchases';
import { formatPrice } from '../../lib/format';
import { parseCents } from '../../lib/payments/money';
import type { Purchase } from '../../lib/payments/purchase';
import type { PaymentMethod } from '../../lib/payments/types';
import { ACCOUNT_TYPES } from '../../lib/raffle/labels';
import { cn } from '../../lib/utils';
import { Button, Card, Field, Input, inputStyles } from '../ui/kit';
import { PurchaseSteps } from './purchase-steps';

const money = (cents: number) => formatPrice(cents / 100);
const QUICK = [500, 1000, 2000, 5000];

/** Recarga: monto y método. Después sigue los mismos pasos de cualquier compra. */
export function TopupForm({ available, methods, minCents, maxCents, roomCents, current }: { /** Puede empezar otra recarga */ available: boolean; methods: PaymentMethod[]; maxCents: number; minCents: number; /** Lo que falta para el máximo */ roomCents: number; current: Purchase | null }) {
  const quick = QUICK.filter((cents) => cents >= minCents && cents <= roomCents);
  const [open, setOpen] = useState(current ? { purchase: current, existing: true } : null);
  const [amount, setAmount] = useState('');
  const [methodId, setMethodId] = useState(methods[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Al enviar el comprobante la página se actualiza y ya no hay recarga disponible: lo que se ve aquí se queda
  if (!open && !available) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const cents = parseCents(amount);
    if (cents === null) return setError('Escribe el monto, por ejemplo 20 o 12,50.');
    setError(null);
    setBusy(true);
    const result = await startTopupAction({ paymentMethodId: methodId, cents }).catch(() => ({ success: false, error: 'No hay conexión. Vuelve a intentarlo.' }) as PurchaseResult);
    setBusy(false);
    if (!result.success || !result.purchase) return setError(result.error ?? 'No pudimos registrar tu recarga.');
    setOpen({ purchase: result.purchase, existing: Boolean(result.existing) });
  };

  return (
    <Card className="space-y-4 p-5 sm:p-6">
      <h2 className="text-lg font-bold">Recargar</h2>
      {open ? <PurchaseSteps key={open.purchase.id} purchase={open.purchase} existing={open.existing} onChange={() => setOpen(null)} /> : (
    <form onSubmit={submit} noValidate className="space-y-4">
      <p className="text-sm text-[color:var(--muted-foreground)]">Transfieres una vez y luego compras al instante. El saldo no vence. Máximo {money(maxCents)} por persona.</p>
      {quick.length > 1 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Montos frecuentes">
          {quick.map((cents) => (
            <button key={cents} type="button" onClick={() => setAmount(String(cents / 100))} aria-pressed={parseCents(amount) === cents} className={cn('min-h-11 rounded-lg border px-4 text-sm font-semibold tabular-nums', parseCents(amount) === cents ? 'border-[color:var(--accent)] text-[color:var(--accent-text)]' : 'border-[color:var(--border)] hover:border-[color:var(--border-strong)]')}>
              {`$${cents / 100}`}
            </button>
          ))}
        </div>
      )}
      <Field label="Monto ($)" htmlFor="topup-amount" hint={`Entre ${money(minCents)} y ${money(roomCents)}.`} error={error} required>
        <Input id="topup-amount" inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => setAmount(event.target.value)} />
      </Field>
      {methods.length > 1 && (
        <Field label="Método de pago" htmlFor="topup-method">
          <select id="topup-method" value={methodId} onChange={(event) => setMethodId(event.target.value)} className={inputStyles}>{methods.map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}</select>
        </Field>
      )}
      <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" aria-hidden />} Continuar al pago</Button>
    </form>
      )}
    </Card>
  );
}

export function WithdrawForm({ balanceCents, holderName }: { balanceCents: number; holderName: string }) {
  const router = useRouter();
  const { showToast } = useToast();
  const [amount, setAmount] = useState((balanceCents / 100).toFixed(2).replace('.', ','));
  const [bankName, setBankName] = useState('');
  const [accountType, setAccountType] = useState('savings');
  const [accountNumber, setAccountNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const cents = parseCents(amount);
    if (cents === null) return setError('Escribe el monto, por ejemplo 12,50.');
    setError(null);
    setBusy(true);
    const result = await requestWithdrawal({ cents, bankName, accountType, accountNumber }).catch(() => ({ success: false, error: 'No hay conexión. Revisa si el retiro aparece antes de repetirlo.' }));
    setBusy(false);
    if (!result.success) return setError(result.error ?? 'No se pudo pedir el retiro.');
    showToast({ type: 'success', description: 'Pedido recibido. Te avisaremos cuando hagamos la transferencia.' });
    router.refresh();
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <p className="text-sm">La cuenta debe estar a nombre de <strong>{holderName}</strong>.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Monto ($)" htmlFor="wd-amount" required><Input id="wd-amount" inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => setAmount(event.target.value)} /></Field>
        <Field label="Banco o cooperativa" htmlFor="wd-bank" required><Input id="wd-bank" value={bankName} maxLength={80} onChange={(event) => setBankName(event.target.value)} /></Field>
        <Field label="Tipo de cuenta" htmlFor="wd-type" required>
          <select id="wd-type" value={accountType} onChange={(event) => setAccountType(event.target.value)} className={inputStyles}>{Object.entries(ACCOUNT_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        </Field>
        <Field label="Número de cuenta" htmlFor="wd-account" hint="Lo guardamos cifrado." required><Input id="wd-account" inputMode="numeric" autoComplete="off" value={accountNumber} maxLength={30} onChange={(event) => setAccountNumber(event.target.value)} /></Field>
      </div>
      {error && <p role="alert" className="text-sm font-medium text-[color:var(--danger)]">{error}</p>}
      <Button type="submit" variant="secondary" disabled={busy}>{busy && <Loader2 className="animate-spin" aria-hidden />} Pedir el retiro</Button>
    </form>
  );
}
