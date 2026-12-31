'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { FileText, Loader2 } from 'lucide-react';
import { takeRefundAsBalance } from '../../lib/actions/balance';
import { submitRefundAccount } from '../../lib/actions/refunds';
import { ACCOUNT_TYPES, REFUND_STATUS, formatDateTime, formatPrice } from '../../lib/raffle/labels';
import { useToast } from '../../hooks/use-toast';
import { orOffline } from '../../lib/offline';
import { Badge, Button, Field, Input, inputStyles } from '../ui/kit';

type Props = {
  refund: {
    id: string;
    withdrawal: boolean;
    destination: string;
    amount: number;
    currency: string;
    reason: string;
    status: string;
    bankName: string | null;
    accountType: string | null;
    /** Número completo: solo se envía a su dueño */
    accountNumber: string | null;
    reference: string | null;
    receiptUrl: string | null;
    dismissReason: string | null;
    paidAt: string | null;
  };
  holderName: string;
  /** Distingue los campos cuando hay varias devoluciones en la página */
  idPrefix?: string;
  /** Ofrece recibirla en el saldo, al instante */
  toBalance?: boolean;
};

/** Estado de una devolución y formulario de la cuenta donde recibirla */
export function RefundCard({ refund, holderName, idPrefix = 'refund', toBalance = false }: Props) {
  const router = useRouter();
  const { showToast } = useToast();
  const [editing, setEditing] = useState(refund.status === 'requested');
  const [bankName, setBankName] = useState(refund.bankName ?? '');
  const [accountType, setAccountType] = useState(refund.accountType ?? 'savings');
  const [accountNumber, setAccountNumber] = useState(refund.accountNumber ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const status = REFUND_STATUS[refund.status] ?? REFUND_STATUS.requested;

  const save = async () => {
    setSaving(true);
    setError(null);
    const result = await orOffline(submitRefundAccount(refund.id, { bankName, accountType, accountNumber }));
    setSaving(false);
    if (!result.success) return setError(result.error ?? 'No se pudo guardar.');
    showToast({ type: 'success', description: 'Cuenta guardada. Te avisaremos cuando hagamos la transferencia.' });
    setEditing(false);
    router.refresh();
  };

  const take = async () => {
    setSaving(true);
    setError(null);
    const result = await orOffline(takeRefundAsBalance(refund.id));
    setSaving(false);
    if (!result.success) return setError(result.error ?? 'No se pudo pasar a tu saldo.');
    showToast({ type: 'success', description: `Sumamos ${formatPrice(refund.amount, refund.currency)} a tu saldo.` });
    router.refresh();
  };

  return (
    <section aria-labelledby={`${idPrefix}-title`} className="space-y-4 rounded-xl border border-[color:var(--border)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={`${idPrefix}-title`} className="text-lg font-bold">{refund.withdrawal ? 'Retiro' : 'Devolución'} de {formatPrice(refund.amount, refund.currency)}</h2>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      {!refund.withdrawal && <p className="text-sm text-[color:var(--muted-foreground)]">Motivo: {refund.reason}</p>}

      {refund.status === 'dismissed' && <p className="text-sm">{refund.withdrawal ? 'No se transfirió y volvió a tu saldo' : 'Se cerró sin transferencia'}: {refund.dismissReason}</p>}
      {refund.status === 'paid' && refund.destination === 'balance' && <p className="text-sm">Lo sumamos a tu saldo el {formatDateTime(refund.paidAt)}.</p>}
      {refund.status === 'paid' && refund.destination !== 'balance' && (
        <div className="space-y-2 text-sm">
          <p>Transferimos el dinero el {formatDateTime(refund.paidAt)}. Referencia: <strong>{refund.reference}</strong>.</p>
          {refund.receiptUrl && (
            <a href={refund.receiptUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 font-semibold text-[color:var(--accent-text)]">
              <FileText className="size-4" aria-hidden /> Ver comprobante
            </a>
          )}
        </div>
      )}

      {refund.status === 'ready' && !editing && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p>{refund.bankName} · {ACCOUNT_TYPES[refund.accountType ?? '']} · <span className="font-mono font-semibold">{refund.accountNumber}</span></p>
          <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>Corregir cuenta</Button>
        </div>
      )}

      {editing && (refund.status === 'requested' || refund.status === 'ready') && (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          {toBalance && refund.status === 'requested' && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--border)] pb-4 text-sm">
              <p>Recíbela ahora en tu saldo, o dinos una cuenta bancaria.</p>
              <Button type="button" variant="secondary" onClick={() => void take()} disabled={saving}>Pasar a mi saldo</Button>
            </div>
          )}
          <p className="text-sm">La cuenta debe estar a nombre de <strong>{holderName}</strong>.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Banco o cooperativa" htmlFor={`${idPrefix}-bank`} required>
              <Input id={`${idPrefix}-bank`} value={bankName} maxLength={80} required onChange={(event) => setBankName(event.target.value)} />
            </Field>
            <Field label="Tipo de cuenta" htmlFor={`${idPrefix}-type`} required>
              <select id={`${idPrefix}-type`} value={accountType} onChange={(event) => setAccountType(event.target.value)} className={inputStyles}>
                {Object.entries(ACCOUNT_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Número de cuenta" htmlFor={`${idPrefix}-account`} hint="Lo guardamos cifrado y solo lo ve quien hace la transferencia." error={error} required>
            <Input id={`${idPrefix}-account`} inputMode="numeric" autoComplete="off" value={accountNumber} maxLength={30} required onChange={(event) => setAccountNumber(event.target.value)} />
          </Field>
          <Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" aria-hidden />} Guardar cuenta</Button>
        </form>
      )}
    </section>
  );
}
