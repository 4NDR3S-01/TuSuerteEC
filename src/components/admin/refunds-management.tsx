'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, FileText, Loader2, Undo2 } from 'lucide-react';
import { dismissRefund, markRefundPaid, revealRefundAccount } from '../../lib/actions/refunds';
import { ACCOUNT_TYPES, REFUND_STATUS, formatDateTime, formatPrice } from '../../lib/raffle/labels';
import { uploadFile } from '../../lib/upload-client';
import { useToast } from '../../hooks/use-toast';
import { cn } from '../../lib/utils';
import { ReceiptInput } from '../payments/receipt-input';
import { Badge, Button, Card, EmptyState, Field, Input, Notice, SectionHeader, inputStyles } from '../ui/kit';

type Refund = {
  id: string;
  transaction_id: string;
  amount: number;
  currency: string;
  reason: string;
  status: 'requested' | 'ready' | 'paid' | 'dismissed';
  bank_name: string | null;
  account_type: string | null;
  account_last4: string | null;
  transfer_reference: string | null;
  receipt_url: string | null;
  dismiss_reason: string | null;
  created_at: string;
  /** Cambia cada vez que el participante corrige su cuenta */
  ready_at: string | null;
  paid_at: string | null;
  profiles: { full_name: string; id_number: string; email: string; phone_number: string | null };
  raffles: { title: string } | null;
};

const TABS: Array<{ value: Refund['status']; label: string; empty: string }> = [
  { value: 'ready', label: 'Por pagar', empty: 'No hay devoluciones por pagar' },
  { value: 'requested', label: 'Esperan la cuenta', empty: 'Nadie tiene pendiente indicar su cuenta' },
  { value: 'paid', label: 'Pagadas', empty: 'Todavía no hay devoluciones pagadas' },
  { value: 'dismissed', label: 'Descartadas', empty: 'No hay devoluciones descartadas' },
];

export function RefundsManagement({ refunds, encryptionReady }: { refunds: Refund[]; encryptionReady: boolean }) {
  const [tab, setTab] = useState<Refund['status']>('ready');
  const visible = refunds.filter((refund) => refund.status === tab);
  const current = TABS.find((item) => item.value === tab)!;

  return (
    <div className="space-y-6">
      <SectionHeader as="h1" title="Devoluciones" description="Haz la transferencia desde tu banco y registra aquí la referencia y el comprobante. El participante recibe un aviso." />
      {!encryptionReady && (
        <Notice tone="danger" title="Falta la clave de cifrado en el servidor">
          Los participantes no pueden registrar su cuenta hasta que configures DATA_ENCRYPTION_KEY.
        </Notice>
      )}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Estado de la devolución">
        {TABS.map((item) => (
          <button
            key={item.value}
            type="button"
            aria-pressed={tab === item.value}
            onClick={() => setTab(item.value)}
            className={cn(
              'rounded-xl px-4 py-2 text-sm font-semibold',
              tab === item.value ? 'bg-[color:var(--foreground)] text-[color:var(--background)]' : 'bg-[color:var(--muted)] text-[color:var(--muted-foreground)]',
            )}
          >
            {item.label} ({refunds.filter((refund) => refund.status === item.value).length})
          </button>
        ))}
      </div>
      {visible.length === 0 ? <EmptyState icon={Undo2} title={current.empty} /> : visible.map((refund) => <RefundItem key={`${refund.id}:${refund.ready_at}`} refund={refund} />)}
    </div>
  );
}

function RefundItem({ refund }: { refund: Refund }) {
  const router = useRouter();
  const { showToast } = useToast();
  const [mode, setMode] = useState<'pay' | 'dismiss' | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const [receipt, setReceipt] = useState<File | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const status = REFUND_STATUS[refund.status];
  const open = refund.status === 'requested' || refund.status === 'ready';

  const run = async (action: () => Promise<{ success: boolean; error?: string }>, success?: string) => {
    setBusy(true);
    try {
      const result = await action();
      if (!result.success) return showToast({ type: 'error', description: result.error ?? 'No se pudo completar.' });
      if (success) {
        showToast({ type: 'success', description: success });
        setMode(null);
        router.refresh();
      }
    } catch (error) {
      showToast({ type: 'error', description: error instanceof Error ? error.message : 'No se pudo completar.' });
    } finally {
      setBusy(false);
    }
  };

  const reveal = () =>
    run(async () => {
      const result = await revealRefundAccount(refund.id);
      if (!result.success) return result;
      if (result.accountVersion !== refund.ready_at) {
        router.refresh();
        return { success: false, error: 'El participante cambió su cuenta. Actualizamos los datos: vuelve a consultarla.' };
      }
      setAccount(result.accountNumber ?? null);
      return result;
    });

  const pay = () =>
    run(async () => {
      if (!receipt) return { success: false, error: 'Adjunta el comprobante de la transferencia.' };
      return markRefundPaid(refund.id, { reference, receiptUrl: await uploadFile(receipt, 'refund-receipts'), accountVersion: refund.ready_at ?? '' });
    }, 'Devolución registrada. Avisamos al participante.');

  const rows: Array<[string, React.ReactNode]> = [
    ['Titular', `${refund.profiles.full_name} · ${refund.profiles.id_number}`],
    ['Contacto', [refund.profiles.email, refund.profiles.phone_number].filter(Boolean).join(' · ')],
    ['Origen', `${refund.raffles?.title ?? 'Pago de plan'} · ${formatDateTime(refund.created_at)}`],
    ['Motivo', refund.reason],
  ];
  if (refund.bank_name) {
    rows.push(['Cuenta', (
      <span key="account" className="inline-flex flex-wrap items-center justify-end gap-2">
        {refund.bank_name} · {ACCOUNT_TYPES[refund.account_type ?? '']} · <span className="font-mono">{account ?? `•••• ${refund.account_last4}`}</span>
        {!account && open && (
          <button type="button" onClick={() => void reveal()} disabled={busy} className="inline-flex items-center gap-1 text-[color:var(--accent)] hover:underline">
            <Eye className="size-4" aria-hidden /> Ver número
          </button>
        )}
      </span>
    )]);
  }
  if (refund.paid_at) rows.push(['Pagada', `${formatDateTime(refund.paid_at)} · Ref. ${refund.transfer_reference}`]);
  if (refund.dismiss_reason) rows.push(['Motivo del descarte', refund.dismiss_reason]);

  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-display text-2xl font-extrabold tabular-nums">{formatPrice(refund.amount, refund.currency)}</p>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      <dl className="divide-y divide-[color:var(--border)] text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex flex-wrap justify-between gap-2 py-2.5">
            <dt className="text-[color:var(--muted-foreground)]">{label}</dt>
            <dd className="text-right font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {refund.receipt_url && (
        <a href={refund.receipt_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm font-semibold text-[color:var(--accent)]">
          <FileText className="size-4" aria-hidden /> Ver comprobante
        </a>
      )}
      {open && mode === null && (
        <div className="flex flex-wrap gap-3">
          {refund.status === 'ready' && <Button onClick={() => setMode('pay')}>Registrar transferencia</Button>}
          <Button variant="secondary" onClick={() => setMode('dismiss')}>Descartar</Button>
        </div>
      )}
      {mode === 'pay' && (
        <div className="space-y-4 border-t border-[color:var(--border)] pt-4">
          <p className="text-sm text-[color:var(--muted-foreground)]">Confirma en tu banco que la cuenta esté a nombre de {refund.profiles.full_name}.</p>
          <Field label="Referencia de la transferencia" htmlFor={`ref-${refund.id}`} required>
            <Input id={`ref-${refund.id}`} value={reference} maxLength={80} onChange={(event) => setReference(event.target.value)} />
          </Field>
          <ReceiptInput file={receipt} onChange={setReceipt} required />
        </div>
      )}
      {mode === 'dismiss' && (
        <div className="space-y-4 border-t border-[color:var(--border)] pt-4">
          <Field label="Motivo (lo verá el participante)" htmlFor={`dis-${refund.id}`} hint="Úsalo solo si ya entregaste el dinero por otro medio o no correspondía devolverlo." required>
            <textarea id={`dis-${refund.id}`} value={reason} maxLength={300} rows={2} onChange={(event) => setReason(event.target.value)} className={inputStyles} />
          </Field>
        </div>
      )}
      {mode && (
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={() => setMode(null)} disabled={busy}>Volver</Button>
          <Button
            variant={mode === 'pay' ? 'primary' : 'danger'}
            disabled={busy}
            onClick={() => void (mode === 'pay' ? pay() : run(() => dismissRefund(refund.id, reason), 'Devolución descartada.'))}
          >
            {busy && <Loader2 className="animate-spin" aria-hidden />} {mode === 'pay' ? 'Confirmar que transferí' : 'Confirmar descarte'}
          </Button>
        </div>
      )}
    </Card>
  );
}
