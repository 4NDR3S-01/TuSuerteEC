import Link from 'next/link';
import type { ReactNode } from 'react';
import { suspensionReason } from '../../../lib/auth/suspension';
import type { PersonDetail } from '../../../lib/queries/people';
import { PAYMENT_STATUS, RAFFLE_STATUS, REFUND_STATUS, ROLE_LABELS, WINNER_STATUS, formatDate, formatPrice } from '../../../lib/raffle/labels';
import { Badge, Notice } from '../../ui/kit';
import { MovementList } from '../../payments/movement-list';
import { AdjustBalanceButton } from '../balance-management';
import { PersonActions } from './actions';

/** Números visibles por sorteo antes de «y N más» */
const TICKETS_SHOWN = 12;

function List<T extends { id: string }>({ title, total, rows, empty, render }: { title: string; total: number; rows: T[]; empty: string; render: (row: T) => { href: string; title: string; detail: ReactNode; badge: ReactNode } }) {
  return (
    <section>
      <h2 className="text-lg font-bold">{title} <span className="text-sm font-medium tabular-nums text-[color:var(--muted-foreground)]">{total}</span></h2>
      {rows.length === 0 ? <p className="mt-2 text-sm text-[color:var(--muted-foreground)]">{empty}</p> : (
        <ul className="mt-2 divide-y divide-[color:var(--border)] border-y border-[color:var(--border)] text-sm">
          {rows.map((row) => {
            const item = render(row);
            return (
              <li key={row.id}>
                <Link href={item.href} className="flex items-start justify-between gap-4 px-2 py-3 hover:bg-[color:var(--muted)]/60">
                  <span className="min-w-0">
                    <span className="block font-semibold [overflow-wrap:anywhere]">{item.title}</span>
                    <span className="block text-xs text-[color:var(--muted-foreground)] [overflow-wrap:anywhere]">{item.detail}</span>
                  </span>
                  <span className="shrink-0">{item.badge}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {total > rows.length && <p className="mt-2 text-xs text-[color:var(--muted-foreground)]">Se muestran los {rows.length} más recientes.</p>}
    </section>
  );
}

export function PersonView({ person, isSelf, balanceOn }: { person: PersonDetail; isSelf: boolean; balanceOn: boolean }) {
  const facts: Array<[string, ReactNode]> = [
    ['Cédula', person.id_number],
    ['Correo', person.email],
    ['Teléfono', person.phone_number],
    ['Ciudad', person.city ?? 'Sin registrar'],
    ['Dirección', person.address || 'Sin registrar'],
    ['Registro', formatDate(person.created_at)],
    ...(person.plan || !person.work ? [['Plan', person.plan ? `${person.plan.name}, hasta el ${formatDate(person.plan.until)}` : 'Sin plan activo'] as [string, ReactNode]] : []),
  ];
  // Quien trabaja en el panel no compra: sus listas solo aparecen si compró antes
  const shows = (total: number) => !person.work || total > 0;
  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <h1 className="text-2xl font-extrabold [overflow-wrap:anywhere] sm:text-3xl">{person.full_name}</h1>
          <p className="flex flex-wrap gap-2">
            <Badge tone="info">{ROLE_LABELS[person.role] ?? person.role}</Badge>
            <Badge tone={person.suspended_at ? 'danger' : 'success'}>{person.suspended_at ? 'Suspendida' : 'Activa'}</Badge>
          </p>
        </div>
        {isSelf ? <p className="text-sm text-[color:var(--muted-foreground)]">Es tu cuenta.</p> : <PersonActions person={{ id: person.id, full_name: person.full_name, role: person.role, suspended: Boolean(person.suspended_at), history: person.history }} raffles={person.raffles.filter((raffle) => !raffle.excluded && ['active', 'verifying'].includes(raffle.status)).map(({ id, title }) => ({ id, title }))} />}
      </header>
      {person.suspended_at && <Notice tone="warning" title={`Suspendida el ${formatDate(person.suspended_at)}: ${suspensionReason(person.suspension_code).label}`}>La persona ve: «{suspensionReason(person.suspension_code).message}»{person.suspension_reason && <span className="block">Nota interna: {person.suspension_reason}</span>}</Notice>}

      <div className="grid gap-x-12 gap-y-9 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <section>
          <h2 className="text-lg font-bold">Datos</h2>
          <dl className="mt-2 divide-y divide-[color:var(--border)] border-y border-[color:var(--border)] text-sm">
            {facts.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 py-2.5">
                <dt className="text-[color:var(--muted-foreground)]">{label}</dt>
                <dd className="text-right font-semibold [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
        <div className="space-y-9">
          {person.work && (
            <section>
              <h2 className="text-lg font-bold">Trabajo en el panel</h2>
              <dl className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3">
                {([['Pagos revisados', person.work.reviewed], ['Contactos con ganadores', person.work.contacts], ['Último movimiento', person.work.lastAt ? formatDate(person.work.lastAt) : 'Ninguno']] as const).map(([label, value]) => (
                  <div key={label}><dt className="text-sm text-[color:var(--muted-foreground)]">{label}</dt><dd className="text-lg font-bold tabular-nums">{value}</dd></div>
                ))}
              </dl>
            </section>
          )}
          {shows(person.rafflesTotal) && <List
            title="Sorteos" total={person.rafflesTotal} rows={person.raffles} empty="No tiene boletos."
            render={(raffle) => ({
              href: `/administrador/sorteos/${raffle.id}`, title: raffle.title,
              detail: `${raffle.count} ${raffle.count === 1 ? 'boleto' : 'boletos'}: ${raffle.tickets.slice(0, TICKETS_SHOWN).map((number) => `#${number}`).join(' ')}${raffle.count > TICKETS_SHOWN ? ` y ${raffle.count - TICKETS_SHOWN} más` : ''}`,
              badge: raffle.excluded ? <Badge tone="danger">Fuera del sorteo</Badge> : <Badge tone={RAFFLE_STATUS[raffle.status]?.tone}>{RAFFLE_STATUS[raffle.status]?.label ?? raffle.status}</Badge>,
            })}
          />}
          {shows(person.paymentsTotal) && <List
            title="Pagos" total={person.paymentsTotal} rows={person.payments} empty="No ha enviado pagos."
            render={(payment) => ({
              href: `/administrador/dinero/pagos?estado=all&pago=${payment.id}`, title: `${formatPrice(payment.amount)} · ${payment.raffles?.title ?? payment.subscriptions?.plans?.name ?? (payment.transaction_type === 'balance_topup' ? 'Recarga de saldo' : 'Plan')}`,
              detail: `${formatDate(payment.created_at)}${payment.receipt_reference ? ` · Ref. ${payment.receipt_reference}` : ''}`,
              badge: <Badge tone={PAYMENT_STATUS[payment.status]?.tone}>{PAYMENT_STATUS[payment.status]?.label ?? payment.status}</Badge>,
            })}
          />}
          {shows(person.prizesTotal) && <List
            title="Premios" total={person.prizesTotal} rows={person.prizes} empty="No ha ganado premios."
            render={(prize) => ({
              href: `/administrador/personas/ganadores?ganador=${prize.id}`, title: prize.raffles.title,
              detail: `Puesto ${prize.prize_position ?? '—'}${prize.raffle_entries ? ` · #${prize.raffle_entries.ticket_number}` : ''} · ${formatDate(prize.created_at)}`,
              badge: <Badge tone={WINNER_STATUS[prize.status]?.tone}>{WINNER_STATUS[prize.status]?.label ?? prize.status}</Badge>,
            })}
          />}
          {(person.balance.movements.total > 0 || (balanceOn && !person.work)) && (
            <section className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-bold">Saldo <span className="tabular-nums">{formatPrice(person.balance.cents / 100)}</span></h2>
                {!isSelf && <AdjustBalanceButton userId={person.id} name={person.full_name} balanceCents={person.balance.cents} />}
              </div>
              {person.balance.movements.total > 0 && <MovementList rows={person.balance.movements.rows} paymentHref={(id) => `/administrador/dinero/pagos?estado=all&pago=${id}`} />}
              {person.balance.movements.pages > 1 && <p className="text-xs text-[color:var(--muted-foreground)]">Se muestran los {person.balance.movements.rows.length} más recientes de {person.balance.movements.total}.</p>}
            </section>
          )}
          {person.refunds.length > 0 && (
            <List
              title="Devoluciones" total={person.refunds.length} rows={person.refunds} empty=""
              render={(refund) => ({
                href: `/administrador/dinero/devoluciones?devolucion=${refund.id}`, title: `${formatPrice(refund.amount)}${refund.raffles ? ` · ${refund.raffles.title}` : refund.transaction_id ? '' : ' · Retiro de saldo'}`,
                detail: refund.paid_at ? `Pagada el ${formatDate(refund.paid_at)}` : `Pedida el ${formatDate(refund.created_at)}`,
                badge: <Badge tone={REFUND_STATUS[refund.status]?.tone}>{REFUND_STATUS[refund.status]?.label ?? refund.status}</Badge>,
              })}
            />
          )}
        </div>
      </div>
    </div>
  );
}
