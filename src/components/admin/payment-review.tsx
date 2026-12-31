'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AlertTriangle, ArrowLeft, CheckCircle2, ExternalLink, FileText, Loader2, Receipt, XCircle } from 'lucide-react';
import { approveManualPayment, rejectManualPayment } from '../../lib/payments/approve-manual-payment';
import type { PaymentAccount } from '../../lib/payments/purchase';
import { TOPUP, paidWithBalance } from '../../lib/balance/method';
import { useToast } from '../../hooks/use-toast';
import { timeAgo } from '../../lib/format';
import type { PaymentRow, PaymentsPage } from '../../lib/queries/operations';
import { discountName } from '../../lib/marketing/rewards';
import { parseCents, toCents } from '../../lib/payments/money';
import { settle } from '../../lib/payments/received';
import { PAYMENT_STATUS, RAFFLE_STATUS, REFUND_STATUS, formatDateTime, formatPrice } from '../../lib/raffle/labels';
import { PaymentCorrection } from './payment-correction';
import { ListFilters } from '../ops/list-filters';
import { Pager } from '../ops/pager';
import { Badge, Button, EmptyState, Field, Input, Notice, inputStyles } from '../ui/kit';
import { cn } from '../../lib/utils';

type Props = {
  data: PaymentsPage;
  /** Para impedir (también en la interfaz) que alguien revise sus propios pagos */
  currentUserId: string;
  /** Administración: puede corregir un pago ya revisado */
  canCorrect: boolean;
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

const CORRECTION_LABELS: Record<string, string> = { void: 'Aprobación anulada', reopen: 'Vuelto a revisar', amount: 'Monto corregido' };

function concept(payment: PaymentRow) {
  const metadata = (payment.metadata ?? {}) as Record<string, unknown>;
  if (payment.transaction_type === TOPUP) return 'Recarga de saldo';
  if (payment.transaction_type === 'subscription') return `Plan ${String(metadata.plan_name ?? payment.subscriptions?.plans?.name ?? '')}`;
  const tickets = Number(metadata.tickets_issued ?? metadata.tickets_requested ?? 1);
  return `${tickets} ${tickets === 1 ? 'boleto' : 'boletos'} · ${payment.raffles?.title ?? 'Sorteo'}`;
}

/** Lista de pagos con el comprobante al lado. En celular se ve uno por pantalla. */
export function PaymentReview({ data, currentUserId, canCorrect, status, params, requested, now }: Props) {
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
                      {payment.due && <span className={cn('block text-xs font-semibold', payment.due < now && 'text-[color:var(--danger)]')}>{payment.due < now ? 'Se pasó el plazo: era el' : 'Revisar antes del'} {formatDateTime(payment.due)}</span>}
                      <span className="block text-xs text-[color:var(--muted-foreground)] [overflow-wrap:anywhere]">{paidWithBalance(payment) ? 'Con saldo' : `Ref. ${payment.receipt_reference ?? 'sin referencia'}`} · {timeAgo(payment.submitted_at ?? payment.created_at, new Date(now))}</span>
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
            {current ? <PaymentDetail key={`${current.id}:${current.status}`} selected={current} currentUserId={currentUserId} canCorrect={canCorrect} onResolved={() => goToNext(current.id)} /> : <Notice tone="neutral" title="Este pago ya no está disponible">Puede que el enlace sea antiguo. Elige otro de la lista.</Notice>}
          </div>
        </div>
      )}
    </div>
  );
}

function PaymentDetail({ selected, currentUserId, canCorrect, onResolved }: { selected: PaymentRow; currentUserId: string; canCorrect: boolean; onResolved: () => void }) {
  const { showToast } = useToast();
  const [action, setAction] = useState<'approve' | 'reject' | null>(null);
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  // Sin opción marcada: quien revisa debe responder
  const [moneyReceived, setMoneyReceived] = useState<boolean | null>(null);
  const [amount, setAmount] = useState((selected.amount).toFixed(2).replace('.', ','));
  // Llegó de menos: qué hacer con ese dinero
  const [shortage, setShortage] = useState<'partial' | 'refund' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  const metadata = (selected.metadata ?? {}) as Record<string, unknown>;

  useEffect(() => {
    if (action) formRef.current?.querySelector<HTMLElement>('button, textarea')?.focus();
  }, [action]);

  const received = parseCents(amount);
  // Sin lugar en el sorteo se devuelve todo, llegue lo que llegue
  const refundsAll = selected.is_late || selected.raffles?.status === 'canceled';
  const orderedTickets = selected.transaction_type === 'subscription' ? null : Number(metadata.tickets_requested ?? 1);
  // Una recarga acredita lo que llegó: nunca falta ni sobra
  const topup = selected.transaction_type === TOPUP;
  const balance = selected.profiles?.balance_account?.cents ?? 0;
  const covers = topup ? null : received ? settle(received, toCents(selected.amount), orderedTickets) : null;
  const short = Boolean(covers && !covers.full && !refundsAll);
  const canSplit = short && Boolean(covers!.tickets);
  const returnAll = action === 'approve' && short && (!canSplit || shortage === 'refund');
  const money = (cents: number) => formatPrice(cents / 100, selected.currency);

  // Contar dos veces la misma transferencia da boletos o una devolución de más: hay que justificarlo
  const explain = selected.duplicate && (action === 'approve' || moneyReceived === true);

  const closeReview = () => {
    setAction(null);
    setReason('');
    setComment('');
    setMoneyReceived(null);
    setShortage(null);
    setError(null);
  };

  const submitReview = async () => {
    setError(null);
    if (action === 'reject' && reason.trim().length < 3) return setError('Indica el motivo del rechazo.');
    if (action === 'reject' && moneyReceived === null) return setError('Indica si el dinero llegó a la cuenta.');
    if ((action === 'approve' || moneyReceived) && !received) return setError('Escribe el monto que llegó al banco, por ejemplo 12,50.');
    if (action === 'approve' && canSplit && shortage === null) return setError('Llegó menos: elige qué hacer con ese dinero.');
    if (explain && comment.trim().length < 10) return setError('Explica por qué no es la misma transferencia.');
    setBusy(true);
    try {
      const result =
        returnAll
          ? await rejectManualPayment({ transactionId: selected.id, rejectionReason: REJECTION_REASONS[0], moneyReceived: true, receivedCents: received!, adminComment: comment || undefined })
          : action === 'approve'
            ? await approveManualPayment({ transactionId: selected.id, receivedCents: received!, acceptPartial: shortage === 'partial', adminComment: comment || undefined })
            : await rejectManualPayment({ transactionId: selected.id, rejectionReason: reason.trim(), moneyReceived: moneyReceived!, receivedCents: moneyReceived ? received! : undefined, adminComment: comment || undefined });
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
  const amountField = (
    <Field label="Monto que llegó al banco" htmlFor="received-amount" required>
      <Input id="received-amount" inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => { setAmount(event.target.value); setShortage(null); }} />
    </Field>
  );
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
          ...(paidWithBalance(selected) ? [] : [['Referencia', selected.receipt_reference ?? '—']]),
          ...(selected.discount_amount > 0
            ? [
                ['Subtotal', formatPrice(selected.subtotal ?? selected.amount + selected.discount_amount, selected.currency)],
                ...selected.discount_redemptions.map((used) => [`Descuento: ${discountName(used.discount_codes)}`, `−${formatPrice(used.amount, selected.currency)}`]),
              ]
            : []),
            ['Enviado', formatDateTime(selected.submitted_at ?? selected.created_at)],
          ...(selected.raffles ? [['Estado del sorteo', RAFFLE_STATUS[selected.raffles.status]?.label ?? selected.raffles.status]] : []),
          ...(selected.reviewed_at ? [['Revisado', `${formatDateTime(selected.reviewed_at)} por ${selected.reviewer?.full_name ?? (paidWithBalance(selected) ? 'el sistema' : '—')}`]] : []),
          ...(selected.received_cents !== null && selected.received_cents !== toCents(selected.amount) ? [['Llegó al banco', money(selected.received_cents)]] : []),
          ...selected.refunds.map((refund) => ['Devolución', `${formatPrice(refund.amount, selected.currency)} · ${(REFUND_STATUS[refund.status]?.label ?? refund.status).toLowerCase()}`]),
          ...(selected.rejection_reason ? [['Motivo del rechazo', selected.rejection_reason]] : []),
          ...(selected.admin_comment ? [['Comentario interno', selected.admin_comment]] : []),
          ...(metadata.notes ? [['Nota del participante', String(metadata.notes)]] : []),
        ].map(([label, value], index) => (
          <div key={`${label}:${index}`} className="flex flex-wrap justify-between gap-2 px-4 py-2.5">
            <dt className="text-[color:var(--muted-foreground)]">{label}</dt>
            <dd className="text-right font-semibold">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-5" hidden={paidWithBalance(selected)}>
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

      {selected.corrections.length > 0 && (
        <div className="mt-5 text-sm">
          <p className="font-semibold">Correcciones</p>
          <ul className="mt-2 space-y-2">
            {selected.corrections.map((item) => (
              <li key={item.id} className="[overflow-wrap:anywhere]">{CORRECTION_LABELS[item.kind] ?? item.kind}, por {item.actor.full_name}, {formatDateTime(item.created_at)}. <span className="text-[color:var(--muted-foreground)]">{item.reason}</span></li>
            ))}
          </ul>
        </div>
      )}
      {canCorrect && ['approved', 'completed', 'rejected'].includes(selected.status) && selected.user_id !== currentUserId && <div className="mt-5"><PaymentCorrection payment={selected} /></div>}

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
                <>
                <p className="text-sm">
                  {topup ? 'Dijo que transfirió' : 'La compra cuesta'} <strong>{formatPrice(selected.amount, selected.currency)}</strong>. Busca en el banco la referencia <strong>{selected.receipt_reference}</strong>.
                  {selected.raffles?.status === 'canceled' && ' El sorteo se canceló: no se emitirán boletos y se creará la devolución.'}
                  {selected.is_late && selected.raffles?.status !== 'canceled' && ' El comprobante llegó cuando esta compra ya no estaba disponible: al aprobar se confirma el dinero y se crea la devolución.'}
                </p>
                {amountField}
                {topup && received !== null && !refundsAll && <p className="text-sm">Se suma lo que llegó. Saldo: {money(balance)} → <strong>{money(balance + received)}</strong>. Lo que pase del máximo por persona se devuelve.</p>}
                {received !== null && covers && !refundsAll && covers.full && covers.excess > 0 && <Notice tone="warning">Llegaron {money(covers.excess)} de más. Al aprobar se crea la devolución.</Notice>}
                {short && !canSplit && <Notice tone="warning">{orderedTickets === null ? 'No alcanza para el plan, y un plan no se da en partes.' : 'No alcanza ni para un boleto.'} Se rechaza el pago y se devuelven {money(received!)}.</Notice>}
                {canSplit && (
                  <fieldset className="space-y-1">
                    <legend className="text-sm font-semibold">Llegaron {money(toCents(selected.amount) - received!)} de menos. ¿Qué hacemos?</legend>
                    <label className="flex min-h-11 items-center gap-3 text-sm"><input type="radio" name="shortage" checked={shortage === 'partial'} onChange={() => setShortage('partial')} className="size-4 shrink-0 accent-[color:var(--accent)]" /> Emitir {covers!.tickets === 1 ? 'el boleto que alcanza' : `los ${covers!.tickets} boletos que alcanzan`}{covers!.excess > 0 && ` y devolver ${money(covers!.excess)}`}</label>
                    <label className="flex min-h-11 items-center gap-3 text-sm"><input type="radio" name="shortage" checked={shortage === 'refund'} onChange={() => setShortage('refund')} className="size-4 shrink-0 accent-[color:var(--accent)]" /> No emitir boletos y devolver {money(received!)}</label>
                  </fieldset>
                )}
                </>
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
                  {moneyReceived && amountField}
                </>
              )}
              <Field label={explain ? 'Por qué no es la misma transferencia (queda registrado)' : 'Comentario interno (opcional)'} htmlFor="review-comment" required={explain}>
                <textarea id="review-comment" value={comment} onChange={(event) => setComment(event.target.value)} maxLength={500} rows={2} className={inputStyles} />
              </Field>
              {error && <p role="alert" className="text-sm font-medium text-[color:var(--danger)]">{error}</p>}
              <div className="flex gap-3">
                <Button variant="secondary" onClick={closeReview} disabled={busy}>Volver</Button>
                <Button variant={action === 'approve' && !returnAll ? 'primary' : 'danger'} className="flex-1" onClick={submitReview} disabled={busy}>
                  {busy && <Loader2 className="animate-spin" aria-hidden />}
                  {returnAll ? 'Rechazar y devolver' : action === 'approve' ? 'Confirmar aprobación' : 'Confirmar rechazo'}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
