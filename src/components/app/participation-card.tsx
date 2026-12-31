import Link from 'next/link';
import { Sparkles } from 'lucide-react';
import type { Participation, ParticipationPayment } from '../../lib/queries/participations';
import { PAYMENT_STATUS, REFUND_STATUS, formatDate, formatDateTime, formatPrice } from '../../lib/raffle/labels';
import { PrizeThumb } from '../admin/raffle-page/header';
import { StageLine } from '../ops/stage-line';
import { GoalProgress } from '../raffles/goal-progress';
import { Badge, Card, Notice } from '../ui/kit';

/** Números visibles antes de «Ver los demás» */
const SHOWN = 20;

const PRIZE_TEXT: Record<string, string> = {
  pending_contact: '¡Ganaste! Acepta tu premio desde tu inicio.',
  contacted: '¡Ganaste! Acepta tu premio desde tu inicio.',
  accepted: '¡Ganaste! Ya aceptaste tu premio: coordinamos la entrega contigo.',
  prize_delivered: '¡Ganaste! Tu premio ya fue entregado.',
};

function Numbers({ tickets, continued = false }: { tickets: Participation['tickets']; continued?: boolean }) {
  return (
    <ul className="flex flex-wrap gap-2" aria-label={continued ? 'Más números de boleto' : 'Números de boleto'}>
      {tickets.map((ticket) => (
        <li key={ticket.number}>
          <Badge tone={ticket.winner ? 'success' : 'neutral'} className="font-mono text-sm">
            #{ticket.number}{ticket.byPlan && <><Sparkles aria-hidden /><span className="sr-only"> por tu plan</span></>}{ticket.winner && <span className="font-sans"> ganador</span>}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

export function PaymentRows({ payments }: { payments: ParticipationPayment[] }) {
  return (
    <ul className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)] text-sm">
      {payments.map((payment) => (
        <li key={payment.id}>
          <Link href={`/app/pagos/${payment.id}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-3 hover:bg-[color:var(--muted)]/60">
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="font-semibold">{formatPrice(payment.amount, payment.currency)}</span> · {payment.plan ? `Plan ${payment.plan}` : `${payment.tickets} ${payment.tickets === 1 ? 'boleto' : 'boletos'}`}
              <span className="block text-xs text-[color:var(--muted-foreground)]">{formatDate(payment.at)}{payment.reference && ` · Ref. ${payment.reference}`}</span>
              {payment.rejection && <span className="block text-xs text-[color:var(--danger)]">Motivo: {payment.rejection}</span>}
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

/** Todo lo de una persona en un sorteo. `brief` deja fuera los pagos (inicio). */
export function ParticipationCard({ item, brief = false }: { item: Participation; brief?: boolean }) {
  const drawn = ['drawn', 'completed'].includes(item.status);
  const over = drawn || item.status === 'canceled';
  const count = item.tickets.length;
  return (
    <Card className="space-y-5 p-5 sm:p-6">
      <div className="flex items-start gap-4">
        <PrizeThumb imageUrl={item.imageUrl} category={item.category} className="size-14 shrink-0" />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold [overflow-wrap:anywhere]">{item.title}</h2>
          <p className="text-sm text-[color:var(--muted-foreground)]">{item.status === 'canceled' ? 'Se canceló y no se sorteó' : drawn ? `Se sorteó el ${formatDateTime(item.drawDate)}` : item.drawDate && new Date(item.drawDate) <= new Date() ? 'Resultado pendiente' : `Se sortea el ${formatDateTime(item.drawDate)}`}</p>
          <Link href={drawn ? `/resultados/${item.id}` : `/app/sorteos/${item.id}`} className="inline-flex min-h-11 items-center text-sm font-semibold underline">{drawn ? 'Ver resultado' : 'Ver sorteo'}</Link>
        </div>
      </div>
      {item.prize && <Notice tone="success">{PRIZE_TEXT[item.prize.status] ?? '¡Ganaste!'}</Notice>}
      {item.excluded && <Notice tone="warning" title="Tus boletos no participan">{item.excluded}</Notice>}
      {drawn && !item.prize && !item.excluded && count > 0 && <p className="text-sm">Esta vez no ganaste.</p>}
      {item.status === 'canceled' ? item.stage.notice && <Notice tone={item.stage.notice.tone}>{item.stage.notice.text}</Notice> : <StageLine info={item.stage} participant />}
      {item.goalPercent !== null && <GoalProgress percent={item.goalPercent} />}
      <div className="space-y-2">
        <h3 className="text-sm font-bold">{count === 0 ? (over ? 'No tuviste boletos en este sorteo' : 'Todavía no tienes boletos') : `Tus boletos (${count})`}</h3>
        {count === 0 && !over && <p className="text-sm text-[color:var(--muted-foreground)]">Tus números aparecen aquí cuando se aprueba tu pago.</p>}
        {count > 0 && <Numbers tickets={item.tickets.slice(0, SHOWN)} />}
        {count > SHOWN && (
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold underline">Ver los otros {count - SHOWN}</summary>
            <Numbers tickets={item.tickets.slice(SHOWN)} continued />
          </details>
        )}
      </div>
      {!brief && item.payments.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-bold">Tus pagos</h3>
          <PaymentRows payments={item.payments} />
        </div>
      )}
    </Card>
  );
}
