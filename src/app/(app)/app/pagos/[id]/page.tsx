import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { prisma } from '../../../../../lib/db';
import { can } from '../../../../../lib/auth/roles';
import { TOPUP, paidWithBalance } from '../../../../../lib/balance/method';
import { getBalanceSettings } from '../../../../../lib/settings';
import { requirePageUser } from '../../../../../lib/auth/get-user';
import { PAYMENT_STATUS, formatDateTime, formatPrice } from '../../../../../lib/raffle/labels';
import { discountName } from '../../../../../lib/marketing/rewards';
import { acceptsProof, toPurchase } from '../../../../../lib/payments/purchase';
import { PurchaseSteps } from '../../../../../components/payments/purchase-steps';
import { toCents } from '../../../../../lib/payments/money';
import { receivedOf } from '../../../../../lib/payments/received';
import { TicketNumbers } from '../../../../../components/app/ticket-numbers';
import { ownRefund } from '../../../../../lib/refunds/own';
import { RefundCard } from '../../../../../components/payments/refund-card';
import { PrintButton } from '../../../../../components/payments/print-button';
import { Badge, Card, Notice } from '../../../../../components/ui/kit';
import { SITE } from '../../../../../config/site';
import { loadOrganizer } from '../../../../../lib/queries/site';

export const dynamic = 'force-dynamic';

/** Comprobante de participación: solo lo ve el dueño del pago */
export default async function PaymentReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requirePageUser(`/app/pagos/${id}`);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const payment = await prisma.payment_transactions.findFirst({
    where: { id, user_id: user.id },
    include: {
      raffles: { select: { id: true, title: true, draw_date: true, status: true, end_date: true, automation_paused_at: true } },
      raffle_entries: { where: { voided: false }, select: { ticket_number: true }, orderBy: { ticket_number: 'asc' } },
      payment_methods: { select: { name: true, type: true, instructions: true, config: true } },
      refunds: { orderBy: { created_at: 'asc' } },
      discount_redemptions: { orderBy: { amount: 'desc' }, select: { amount: true, discount_codes: { select: { code: true, source: true } } } },
      subscriptions: { select: { current_period_start: true, current_period_end: true, plans: { select: { name: true } } } },
    },
  });
  if (!payment) notFound();
  const { legalName } = await loadOrganizer();
  const balanceOn = can(user.role, 'raffles.participate') && (await getBalanceSettings()).enabled;
  const topup = payment.transaction_type === TOPUP;
  const raffle = payment.raffles;
  const selling = raffle?.status === 'active' && !raffle.automation_paused_at && (!raffle.end_date || raffle.end_date > new Date());
  // Dónde repetir un pago rechazado; si el sorteo ya cerró o el dinero se devuelve, no se ofrece
  const refunding = payment.refunds.some((refund) => refund.status !== 'dismissed');
  const again = refunding ? null : topup ? '/app/saldo' : !raffle ? '/app/planes' : selling ? `/app/sorteos/${raffle.id}/comprar` : null;

  const fixable = !refunding && acceptsProof(payment);
  const received = receivedOf(payment);
  // Lo devuelto por completo ya no es una participación
  const live = received > payment.refunds.filter((refund) => refund.status !== 'dismissed').reduce((sum, refund) => sum + toCents(refund.amount), 0);
  const status = PAYMENT_STATUS[payment.status] ?? PAYMENT_STATUS.pending;
  const metadata = (payment.metadata ?? {}) as { tickets_requested?: number; tickets_issued?: number; plan_name?: string };
  const rows: Array<[string, string]> = [
    ['Código del pago', payment.id],
    ['Titular', user.fullName],
    ['Cédula', user.idNumber],
    ['Fecha de la compra', formatDateTime(payment.created_at)],
    ...(metadata.tickets_requested && !payment.subscription_id ? [['Boletos pedidos', String(metadata.tickets_requested)] as [string, string]] : []),
    ['Método', payment.payment_methods.name],
    ...(paidWithBalance(payment) ? [] : [['Referencia del comprobante', payment.receipt_reference ?? '—'] as [string, string]]),
  ];
  if (payment.subtotal && payment.discount_amount > 0) {
    rows.push(['Subtotal', formatPrice(payment.subtotal, payment.currency)]);
    for (const used of payment.discount_redemptions) rows.push([`Descuento: ${discountName(used.discount_codes)}`, `−${formatPrice(used.amount, payment.currency)}`]);
  }
  rows.push([['approved', 'completed'].includes(payment.status) ? 'Total pagado' : 'Total a pagar', formatPrice(payment.amount, payment.currency)]);
  if (payment.received_cents !== null && payment.received_cents !== toCents(payment.amount)) rows.push(['Lo que nos llegó', formatPrice(payment.received_cents / 100, payment.currency)]);
  if (metadata.tickets_issued && metadata.tickets_issued !== metadata.tickets_requested) rows.push(['Boletos emitidos', String(metadata.tickets_issued)]);
  if (payment.reviewed_at) rows.push(['Fecha de verificación', formatDateTime(payment.reviewed_at)]);

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6">
      <div className="flex items-center justify-between print:hidden">
        <Link href="/app/pagos" className="inline-flex items-center gap-1.5 text-sm font-medium text-[color:var(--muted-foreground)] hover:text-[color:var(--foreground)]">
          <ArrowLeft className="size-4" aria-hidden /> Pagos
        </Link>
        {payment.status === 'approved' && <PrintButton />}
      </div>

      <Card className="space-y-6 p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[color:var(--muted-foreground)]">{legalName ?? SITE.name}</p>
            <h1 className="mt-1 text-2xl font-extrabold">
              {payment.status === 'approved' && live && !topup ? 'Comprobante de participación' : 'Detalle del pago'}
            </h1>
            <p className="text-sm text-[color:var(--muted-foreground)]">
              {topup ? 'Recarga de saldo' : payment.transaction_type === 'subscription' ? `Plan ${metadata.plan_name ?? payment.subscriptions?.plans?.name ?? ''}` : payment.raffles?.title}
            </p>
          </div>
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>

        <dl className="divide-y divide-[color:var(--border)] rounded-xl border border-[color:var(--border)] text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="flex flex-wrap justify-between gap-2 px-4 py-3">
              <dt className="text-[color:var(--muted-foreground)]">{label}</dt>
              <dd className="break-all font-semibold">{value}</dd>
            </div>
          ))}
        </dl>

        {payment.raffle_entries.length > 0 && (
          <div>
            <p className="text-sm font-semibold">Boletos emitidos</p>
            <TicketNumbers className="mt-2" tickets={payment.raffle_entries.map((entry) => ({ number: entry.ticket_number }))} />
            {payment.raffles && <p className="mt-2 text-xs text-[color:var(--muted-foreground)]">Fecha del sorteo: {formatDateTime(payment.raffles.draw_date)}</p>}
          </div>
        )}

        {payment.subscriptions && (
          <p className="text-sm">
            Vigencia del plan: {formatDateTime(payment.subscriptions.current_period_start)} – {formatDateTime(payment.subscriptions.current_period_end)}
          </p>
        )}

        {payment.refunds.map((refund) => (
          <RefundCard key={`${refund.id}:${refund.updated_at.toISOString()}`} idPrefix={refund.id} holderName={user.fullName} refund={ownRefund(refund)} toBalance={balanceOn} />
        ))}

        {payment.status === 'pending' && <Notice tone="warning">{payment.is_late ? 'Recibimos tu comprobante cuando esta compra ya no estaba disponible. Si confirmamos que recibimos el dinero, te lo devolvemos.' : 'Tu pago está en revisión. Te avisaremos cuando lo verifiquemos.'}</Notice>}
        {payment.status === 'expired' && <Notice tone="warning" title="Tu compra venció sin comprobante">Si ya transferiste, envía el comprobante aquí. Si no, no tienes que hacer nada.</Notice>}
        {payment.status === 'canceled' && <Notice tone="info" title="Cambiaste esta compra">Si llegaste a transferir por ella, envía el comprobante aquí.</Notice>}
        {payment.status === 'rejected' && (
          <Notice tone="danger" title="Pago no verificado">
            {payment.rejection_reason}. Si crees que es un error, <Link href="/ayuda#contacto" className="underline">contáctanos</Link>.
            </Notice>
        )}
        {fixable && <div className="border-t border-[color:var(--border)] pt-6"><PurchaseSteps key={payment.status} purchase={toPurchase(payment)} /></div>}
        {again && payment.status === 'rejected' && <p className="text-sm">¿No llegaste a pagar? <Link href={again} className="font-semibold underline">Haz una compra nueva</Link>.</p>}

        {payment.status === 'approved' && live && !topup && (
          <p className="flex items-start gap-2 text-xs text-[color:var(--muted-foreground)]">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-[color:var(--success)]" aria-hidden />
            {paidWithBalance(payment) ? 'Pagado con tu saldo.' : 'Pago verificado por nuestro equipo.'} Este comprobante resume tu participación; los números de boleto también figuran en la lista pública de boletos del sorteo.
          </p>
        )}
      </Card>
    </div>
  );
}
