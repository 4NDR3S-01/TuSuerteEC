import Link from 'next/link';
import type { Participation, ParticipationPayment } from '../../lib/queries/participations';
import { PAYMENT_STATUS, RAFFLE_STATUS, REFUND_STATUS, formatDate, formatDateTime, formatPrice } from '../../lib/raffle/labels';
import { plural } from '../../lib/format';
import { PrizeThumb } from '../admin/raffle-page/header';
import { StageLine } from '../ops/stage-line';
import { GoalProgress } from '../raffles/goal-progress';
import { Badge, ButtonLink, Card, Notice } from '../ui/kit';
import { TicketNumbers } from './ticket-numbers';

/** Números visibles antes de «Ver los demás» */
const SHOWN = 20;

const PRIZE_TEXT: Record<string, string> = {
  pending_contact: '¡Ganaste! Acepta tu premio desde tu inicio.',
  contacted: '¡Ganaste! Acepta tu premio desde tu inicio.',
  accepted: '¡Ganaste! Ya aceptaste tu premio: coordinamos la entrega contigo.',
  prize_delivered: '¡Ganaste! Tu premio ya fue entregado.',
};

export function PaymentRows({ payments }: { payments: ParticipationPayment[] }) {
  return (
    <ul className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)] text-sm">
      {payments.map((payment) => (
        <li key={payment.id}>
          <Link href={`/app/pagos/${payment.id}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 min-h-11 py-3 hover:text-[color:var(--accent-text)]">
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="font-semibold">{formatPrice(payment.amount, payment.currency)}</span> · {payment.topup ? 'Recarga de saldo' : payment.plan ? `Plan ${payment.plan}` : plural(payment.tickets, 'boleto')}{payment.raffle && ` de ${payment.raffle}`}
              <span className="block text-sm text-[color:var(--muted-foreground)]">{formatDate(payment.at)}{payment.reference && ` · Ref. ${payment.reference}`}</span>
              {payment.rejection && <span className="block text-sm text-[color:var(--danger)]">Motivo: {payment.rejection}</span>}
            </span>
            <span className="flex flex-wrap gap-2">
              <Badge tone={PAYMENT_STATUS[payment.status]?.tone}>{PAYMENT_STATUS[payment.status]?.label ?? payment.status}</Badge>
              {payment.refund && <Badge tone={REFUND_STATUS[payment.refund]?.tone}>Devolución: {REFUND_STATUS[payment.refund]?.label ?? payment.refund}</Badge>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Todo lo de una persona en un sorteo. `brief` muestra solo la cita y los números (inicio). */
export function ParticipationCard({ item, brief = false }: { item: Participation; brief?: boolean }) {
  const drawn = ['drawn', 'completed'].includes(item.status);
  const over = drawn || item.status === 'canceled';
  const count = item.tickets.length;
  const status = RAFFLE_STATUS[item.status];
  const waiting = item.payments.filter((payment) => payment.status === 'pending');
  const open = item.payments.filter((payment) => payment.status === 'rejected' || payment.status === 'awaiting');
  const when = item.status === 'canceled' ? 'Se canceló y no se sorteó' : drawn ? `Se sorteó el ${formatDateTime(item.drawDate)}` : item.drawDate && new Date(item.drawDate) <= new Date() ? 'Resultado pendiente' : `Se sortea el ${formatDateTime(item.drawDate)}`;
  return (
    <Card className="space-y-4 p-5 sm:p-6">
      <div className="flex items-start gap-4">
        <PrizeThumb imageUrl={item.imageUrl} category={item.category} className="size-14 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h3 className="text-lg font-bold [overflow-wrap:anywhere]">{item.title}</h3>
            {!brief && status && <Badge tone={status.tone}>{status.label}</Badge>}
          </div>
          <p className="text-sm text-[color:var(--muted-foreground)]">{when}</p>
        </div>
      </div>

      {item.prize && <Notice tone="success">{PRIZE_TEXT[item.prize.status] ?? '¡Ganaste!'}</Notice>}
      {item.excluded && <Notice tone="warning" title="Tus boletos no participan">{item.excluded}</Notice>}
      {drawn && !item.prize && !item.excluded && count > 0 && <p className="text-sm">Esta vez no ganaste.</p>}
      {item.status === 'canceled' && item.stage.notice && <Notice tone={item.stage.notice.tone}>{item.stage.notice.text}</Notice>}

      {count > 0 && <TicketNumbers tickets={item.tickets.slice(0, SHOWN)} />}
      {count > SHOWN && (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold underline">Ver los otros {count - SHOWN}</summary>
          <TicketNumbers tickets={item.tickets.slice(SHOWN)} label="Más números de boleto" />
        </details>
      )}
      {waiting.map((payment) => (
        <p key={payment.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <Badge tone="warning">En revisión</Badge>
          <span>{plural(payment.tickets, 'boleto')} por {formatPrice(payment.amount, payment.currency)}. Recibirás tus números al aprobar el pago.</span>
        </p>
      ))}
      {!brief && open.length > 0 && !over && <PaymentRows payments={open.map((payment) => ({ ...payment, raffle: null }))} />}
      {over && count === 0 && !item.excluded && <p className="text-sm text-[color:var(--muted-foreground)]">No tuviste boletos en este sorteo.</p>}

      {!brief && item.status !== 'canceled' && !over && <StageLine info={item.stage} participant />}
      {!brief && item.goalPercent !== null && <GoalProgress percent={item.goalPercent} />}
      <ButtonLink variant="secondary" href={drawn ? `/resultados/${item.id}` : `/app/sorteos/${item.id}`} aria-label={`${drawn ? 'Ver el resultado' : 'Ver el sorteo'}: ${item.title}`}>{drawn ? 'Ver el resultado' : 'Ver el sorteo'}</ButtonLink>
    </Card>
  );
}
