'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AlertTriangle, ArrowLeft, CheckCircle2, ExternalLink, FileText, Loader2, Receipt, XCircle } from 'lucide-react';
import { approveManualPayment, rejectManualPayment } from '../../lib/payments/approve-manual-payment';
import type { PaymentAccount } from '../../lib/payments/purchase';
import { useToast } from '../../hooks/use-toast';
import { timeAgo } from '../../lib/format';
import type { PaymentRow, PaymentsPage } from '../../lib/queries/operations';
import { PAYMENT_STATUS, RAFFLE_STATUS, formatDateTime, formatPrice } from '../../lib/raffle/labels';
import { ListFilters } from '../ops/list-filters';
import { Pager } from '../ops/pager';
import { Badge, Button, EmptyState, Field, Notice, inputStyles } from '../ui/kit';
import { cn } from '../../lib/utils';

type Props = {
  data: PaymentsPage;
  /** Para impedir (también en la interfaz) que alguien revise sus propios pagos */
  currentUserId: string;
  status: string;
  /** Parámetros de la dirección que se conservan al filtrar, paginar y abrir un pago */
  params: Record<string, string | undefined>;
  /** Se pidió un pago concreto en la dirección */
  requested: boolean;
  now: string;
};

const REJECTION_REASONS = [
  'El monto no coincide con el valor a pagar',
  'No encontramos la transferencia en el estado de cuenta',
  'El comprobante es ilegible o está incompleto',
  'El comprobante ya fue usado en otra solicitud',
  'El sorteo cerró antes de verificar el pago; se hará la devolución',
];

function concept(payment: PaymentRow) {
  const metadata = (payment.metadata ?? {}) as Record<string, unknown>;
  if (payment.transaction_type === 'subscription') return `Plan ${String(metadata.plan_name ?? payment.subscriptions?.plans?.name ?? '')}`;
  const tickets = Number(metadata.tickets_requested ?? 1);
  return `${tickets} ${tickets === 1 ? 'boleto' : 'boletos'} · ${payment.raffles?.title ?? 'Sorteo'}`;
}

/** Lista de pagos con el comprobante al lado. En celular se ve uno por pantalla. */
export function PaymentReview({ data, currentUserId, status, params, requested, now }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  // Mientras carga el pago elegido, el anterior sigue a la vista pero no se puede aprobar por error
  const [opening, startOpening] = useTransition();
  const [target, setTarget] = useState<string | null>(null);
  const current = data.selected ?? (requested ? null : data.rows[0] ?? null);

  const active = opening ? target : current?.id;

  const hrefOf = (id: string | null) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
    if (data.page > 1) query.set('pagina', String(data.page));
    if (id) query.set('pago', id);
    return `${pathname}?${query}`;
  };

  const goToNext = (resolved: string) => {
    const index = data.rows.findIndex((row) => row.id === resolved);
    const pending = [...data.rows.slice(index + 1), ...data.rows.slice(0, Math.max(index, 0))].find((row) => row.id !== resolved && row.status === 'pending' && row.user_id !== currentUserId);
    router.replace(hrefOf(pending?.id ?? null), { scroll: false });
    router.refresh();
  };

  return (
    <div className="space-y-5">
      <div className={cn(requested && 'hidden lg:block')}>
        <ListFilters
          label="Estado del pago"
          options={[
            { value: 'pending', label: 'Por revisar', count: data.counts.pending },
            { value: 'approved', label: 'Aprobados', count: data.counts.approved },
            { value: 'rejected', label: 'Rechazados', count: data.counts.rejected },
            { value: 'all', label: 'Todos', count: data.counts.all },
          ]}
          value={status}
          params={params}
          search="Nombre, cédula, correo o referencia"
        />
      </div>

      {data.rows.length === 0 && !requested ? (
        <EmptyState icon={status === 'pending' && !params.q ? CheckCircle2 : Receipt} title={status === 'pending' && !params.q ? 'No hay pagos por revisar' : 'No hay pagos con estos filtros'} />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <div className={cn('space-y-4', requested && 'hidden lg:block')}>
            <ul className="border-y border-[color:var(--border)]">
              {data.rows.map((payment) => (
                <li key={payment.id} className="border-b border-[color:var(--border)] last:border-b-0">
                  <Link
                    href={hrefOf(payment.id)}
                    scroll={false}
                    onNavigate={(event) => {
                      event.preventDefault();
                      setTarget(payment.id);
                      startOpening(() => router.push(hrefOf(payment.id), { scroll: false }));
                    }}
                    aria-current={active === payment.id ? 'true' : undefined}
                    className={cn('flex items-start justify-between gap-3 border-l-4 border-transparent px-3 py-3.5 hover:bg-[color:var(--muted)]/60', active === payment.id && 'lg:border-[color:var(--foreground)] lg:bg-[color:var(--muted)]')}
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold [overflow-wrap:anywhere]">{payment.profiles?.full_name ?? 'Usuario'}</span>
                      <span className="block text-sm text-[color:var(--muted-foreground)] [overflow-wrap:anywhere]">{concept(payment)}</span>
                      <span className="block text-xs text-[color:var(--muted-foreground)] [overflow-wrap:anywhere]">Ref. {payment.receipt_reference ?? 'sin referencia'} · {timeAgo(payment.submitted_at ?? payment.created_at, new Date(now))}</span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1.5">
                      <span className="font-bold tabular-nums">{formatPrice(payment.amount, payment.currency)}</span>
                      {payment.is_late && payment.status === 'pending' && <Badge tone="warning">Para devolver</Badge>}
                      {payment.duplicate && <Badge tone="danger"><AlertTriangle aria-hidden /> Repetida</Badge>}
                      {payment.user_id === currentUserId && <Badge>Pago propio</Badge>}
                      {status === 'all' && <Badge tone={PAYMENT_STATUS[payment.status]?.tone}>{PAYMENT_STATUS[payment.status]?.label}</Badge>}
                    </span>
                  </Link>
                </li>
              ))}
              {data.rows.length === 0 && <li className="py-6 text-sm text-[color:var(--muted-foreground)]">No hay más pagos en esta lista.</li>}
            </ul>
            <Pager page={data.page} pages={data.pages} total={data.total} params={params} noun={['pago', 'pagos']} />
          </div>

          <div aria-busy={opening} inert={opening} className={cn('transition-opacity', opening && 'opacity-50', !requested && 'hidden lg:block')}>
            {requested && (
              <Link href={hrefOf(null)} className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-semibold lg:hidden"><ArrowLeft className="size-4" aria-hidden /> Volver a la lista</Link>
            )}
            {current ? <PaymentDetail key={current.id} selected={current} currentUserId={currentUserId} onResolved={() => goToNext(current.id)} /> : <Notice tone="neutral" title="Este pago ya no está disponible">Puede que el enlace sea antiguo. Elige otro de la lista.</Notice>}
          </div>
        </div>
      )}
    </div>
  );
}

function PaymentDetail({ selected, currentUserId, onResolved }: { selected: PaymentRow; currentUserId: string; onResolved: () => void }) {
  const { showToast } = useToast();
  const [action, setAction] = useState<'approve' | 'reject' | null>(null);
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  // Sin opción marcada: quien revisa debe responder
  const [moneyReceived, setMoneyReceived] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  const metadata = (selected.metadata ?? {}) as Record<string, unknown>;

  useEffect(() => {
    if (action) formRef.current?.querySelector<HTMLElement>('button, textarea')?.focus();
  }, [action]);

  // Contar dos veces la misma transferencia da boletos o una devolución de más: hay que justificarlo
  const explain = selected.duplicate && (action === 'approve' || moneyReceived === true);

  const closeReview = () => {
    setAction(null);
    setReason('');
    setComment('');
    setMoneyReceived(null);
    setError(null);
  };

  const submitReview = async () => {
    setError(null);
    if (action === 'reject' && reason.trim().length < 3) return setError('Indica el motivo del rechazo.');
    if (action === 'reject' && moneyReceived === null) return setError('Indica si el dinero llegó a la cuenta.');
    if (explain && comment.trim().length < 10) return setError('Explica por qué no es la misma transferencia.');
    setBusy(true);
    try {
      const result =
        action === 'approve'
          ? await approveManualPayment({ transactionId: selected.id, adminComment: comment || undefined })
          : await rejectManualPayment({ transactionId: selected.id, rejectionReason: reason.trim(), moneyReceived: moneyReceived!, adminComment: comment || undefined });
      if (result.success) showToast({ type: 'success', description: result.message ?? 'Revisión registrada.' });
      else if (result.resolvedBy) showToast({ type: 'info', description: `${result.error} Seguimos con el siguiente.` });
      else return setError(result.error ?? 'No se pudo procesar la revisión.');
      onResolved();
    } catch {
      setError('No hay conexión. Lo que escribiste sigue aquí: vuelve a intentarlo.');
    } finally {
      setBusy(false);
    }
  };

  const shown = (metadata.payment_account as PaymentAccount | undefined)?.config;
  const account = shown?.manual ? [shown.manual.bankName, shown.manual.accountNumber].filter(Boolean).join(' · ') : [shown?.qr?.provider, shown?.qr?.accountId].filter(Boolean).join(' · ');
  const status = PAYMENT_STATUS[selected.status] ?? PAYMENT_STATUS.pending;
  return (
    <section aria-labelledby="payment-detail-title" className="lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:pr-1">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-display text-3xl font-extrabold tabular-nums">{formatPrice(selected.amount, selected.currency)}</p>
          <h2 id="payment-detail-title" className="text-sm text-[color:var(--muted-foreground)]">Pago de {selected.profiles?.full_name ?? 'usuario'}</h2>
        </div>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>

      {selected.duplicate && (
        <div className="mt-4 flex gap-2 rounded-xl bg-[color:var(--danger-soft)] p-3 text-sm text-[color:var(--danger)]">
          <AlertTriangle className="size-5 shrink-0" aria-hidden />
          <div className="min-w-0 space-y-1">
            <p className="font-semibold">Puede ser una transferencia ya usada. Comprueba en el banco que sean dos distintas.</p>
            <ul className="space-y-1">
              {selected.matches.map((match) => (
                <li key={match.id} className="[overflow-wrap:anywhere]">
                  {match.same_reference ? `Misma referencia${match.same_method ? '' : ', con otro método'}` : 'Mismo archivo'}: pago de {match.full_name}, {(PAYMENT_STATUS[match.status]?.label ?? match.status).toLowerCase()}, {formatDateTime(match.created_at)}.
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <dl className="mt-5 divide-y divide-[color:var(--border)] rounded-xl border border-[color:var(--border)] text-sm">
        {[
          ['Participante', `${selected.profiles?.full_name ?? '—'} · ${selected.profiles?.id_number ?? ''}`],
          ['Correo', selected.profiles?.email ?? '—'],
          ['Concepto', concept(selected)],
          ['Método', selected.payment_methods?.name ?? '—'],
          ...(account ? [['Cuenta que vio al pagar', account]] : []),
          ['Referencia', selected.receipt_reference ?? '—'],
          ...(selected.discount_amount > 0
            ? [
                ['Subtotal', formatPrice(selected.subtotal ?? selected.amount + selected.discount_amount, selected.currency)],
                [`Descuento ${selected.discount_codes?.code ?? ''}`, `−${formatPrice(selected.discount_amount, selected.currency)}`],
              ]
            : []),
                ['Enviado', formatDateTime(selected.submitted_at ?? selected.created_at)],
          ...(selected.raffles ? [['Estado del sorteo', RAFFLE_STATUS[selected.raffles.status]?.label ?? selected.raffles.status]] : []),
          ...(selected.reviewed_at ? [['Revisado', `${formatDateTime(selected.reviewed_at)} por ${selected.reviewer?.full_name ?? '—'}`]] : []),
          ...(selected.rejection_reason ? [['Motivo del rechazo', selected.rejection_reason]] : []),
          ...(selected.admin_comment ? [['Comentario interno', selected.admin_comment]] : []),
          ...(metadata.notes ? [['Nota del participante', String(metadata.notes)]] : []),
        ].map(([label, value]) => (
          <div key={label} className="flex flex-wrap justify-between gap-2 px-4 py-2.5">
            <dt className="text-[color:var(--muted-foreground)]">{label}</dt>
            <dd className="text-right font-semibold">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-5">
        <p className="text-sm font-semibold">Comprobante</p>
        {selected.receipt_url ? (
          selected.receipt_url.endsWith('.pdf') ? (
            <a href={selected.receipt_url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-2 text-sm font-semibold underline">
              <FileText className="size-4" aria-hidden /> Descargar PDF
            </a>
          ) : (
            <a href={selected.receipt_url} target="_blank" rel="noopener noreferrer" className="mt-2 block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={selected.receipt_url} alt="Comprobante de pago" className="max-h-[28rem] w-full rounded-xl border border-[color:var(--border)] object-contain" />
              <span className="mt-1 inline-flex items-center gap-1 text-xs text-[color:var(--muted-foreground)]"><ExternalLink className="size-3" aria-hidden /> Abrir en tamaño completo</span>
            </a>
          )
        ) : (
          <p className="mt-1 text-sm text-[color:var(--muted-foreground)]">El participante no adjuntó archivo.</p>
        )}
      </div>

      {selected.status === 'pending' && (
        <div className={cn('-mx-4 mt-6 space-y-4 border-t border-[color:var(--border)] bg-[color:var(--background)] px-4 py-4 sm:mx-0 sm:px-0', action === null && 'sticky bottom-14 lg:bottom-0')}>
          {selected.user_id === currentUserId ? (
            <p className="text-sm text-[color:var(--muted-foreground)]">Este pago es tuyo: otra persona del equipo debe revisarlo.</p>
          ) : action === null ? (
            <div className="flex gap-3">
              <Button className="flex-1" onClick={() => setAction('approve')}><CheckCircle2 aria-hidden /> Aprobar</Button>
              <Button variant="secondary" className="flex-1" onClick={() => setAction('reject')}><XCircle aria-hidden /> Rechazar</Button>
            </div>
          ) : (
            <div ref={formRef} className="space-y-4">
              {action === 'approve' ? (
                <p className="text-sm">
                  Confirmo que recibí <strong>{formatPrice(selected.amount, selected.currency)}</strong> con la referencia <strong>{selected.receipt_reference}</strong>.
                  {selected.raffles?.status === 'canceled' && ' El sorteo se canceló: no se emitirán boletos y se creará la devolución.'}
                  {selected.is_late && selected.raffles?.status !== 'canceled' && ' El comprobante llegó cuando esta compra ya no estaba disponible: al aprobar se confirma el dinero y se crea la devolución.'}
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {REJECTION_REASONS.map((preset) => (
                      <button key={preset} type="button" onClick={() => setReason(preset)} className={cn('min-h-9 rounded-lg border px-2.5 py-1 text-left text-xs', reason === preset ? 'border-[color:var(--foreground)] font-semibold' : 'border-[color:var(--border)]')}>
                        {preset}
                      </button>
                    ))}
                  </div>
                  <Field label="Motivo (lo verá el participante)" htmlFor="reject-reason" required>
                    <textarea id="reject-reason" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} rows={2} className={inputStyles} />
                  </Field>
                  <fieldset className="space-y-2">
                    <legend className="text-sm font-semibold">¿El dinero llegó a la cuenta? <span className="text-[color:var(--danger)]" aria-hidden>*</span></legend>
                    {[
                      { value: true, label: 'Sí llegó: crear la devolución' },
                      { value: false, label: 'No llegó' },
                    ].map((option) => (
                      <label key={option.label} className="flex items-center gap-2 text-sm">
                        <input type="radio" name="money-received" checked={moneyReceived === option.value} onChange={() => setMoneyReceived(option.value)} className="size-4 accent-[color:var(--accent)]" />
                        {option.label}
                      </label>
                    ))}
                  </fieldset>
                </>
              )}
              <Field label={explain ? 'Por qué no es la misma transferencia (queda registrado)' : 'Comentario interno (opcional)'} htmlFor="review-comment" required={explain}>
                <textarea id="review-comment" value={comment} onChange={(event) => setComment(event.target.value)} maxLength={500} rows={2} className={inputStyles} />
              </Field>
              {error && <p role="alert" className="text-sm font-medium text-[color:var(--danger)]">{error}</p>}
              <div className="flex gap-3">
                <Button variant="secondary" onClick={closeReview} disabled={busy}>Volver</Button>
                <Button variant={action === 'approve' ? 'primary' : 'danger'} className="flex-1" onClick={submitReview} disabled={busy}>
                  {busy && <Loader2 className="animate-spin" aria-hidden />}
                  {action === 'approve' ? 'Confirmar aprobación' : 'Confirmar rechazo'}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
