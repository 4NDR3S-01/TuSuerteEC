'use client';

import { useMemo, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { previewRaffleDiscount } from '../../app/(app)/app/sorteos/[id]/actions';
import { startRafflePurchaseAction } from '../../lib/actions/purchases';
import type { Purchase } from '../../lib/payments/purchase';
import type { PaymentMethod } from '../../lib/payments/types';
import { formatPrice } from '../../lib/raffle/labels';
import { DiscountField, DiscountRows, useDiscounts, type MyDiscounts } from '../payments/discount-field';
import { PaidResult, PaymentButton, PaymentOptions, usePayment } from '../payments/payment-choice';
import { PurchaseSteps } from '../payments/purchase-steps';
import { Button, Notice } from '../ui/kit';
import { cn } from '../../lib/utils';
import { plural } from '@/lib/format';

type Props = {
  raffleId: string;
  ticketPrice: number;
  /** Boletos que todavía puede pedir (null = sin límite) */
  remainingAllowance: number | null;
  paymentMethods: PaymentMethod[];
  myDiscounts: MyDiscounts;
  /** Saldo disponible; `null` si no se puede pagar con saldo */
  balanceCents?: number | null;
  /** Compra sin terminar en este sorteo */
  current?: Purchase | null;
};

const MAX_PER_REQUEST = 100;
const QUICK_PICKS = [1, 3, 5, 10];

function cents(value: number) {
  return Math.round(value * 100);
}

/**
 * Compra de boletos: cantidad, descuento y método. Al continuar, la compra queda registrada y siguen sus pasos.
 * El total que ve la persona lo recalcula el servidor; si no coincide, no se registra.
 */
export function RafflePurchasePanel({ raffleId, ticketPrice, remainingAllowance, paymentMethods, myDiscounts, balanceCents = null, current = null }: Props) {
  const maxTickets = Math.max(0, Math.min(MAX_PER_REQUEST, remainingAllowance ?? MAX_PER_REQUEST));
  const [tickets, setTickets] = useState(Math.min(1, maxTickets));
  const [open, setOpen] = useState<{ purchase: Purchase; existing: boolean } | null>(current ? { purchase: current, existing: true } : null);

  const subtotalCents = cents(ticketPrice) * tickets;
  const discounts = useDiscounts({ subtotalCents, mine: myDiscounts });
  const payment = usePayment({
    methods: paymentMethods, balanceCents, totalCents: discounts.totalCents,
    start: (how) => startRafflePurchaseAction(raffleId, { ...how, tickets, amount: discounts.totalCents / 100, ...discounts.input }),
  });
  const quickPicks = useMemo(() => QUICK_PICKS.filter((value) => value <= maxTickets), [maxTickets]);

  if (open) return <PurchaseSteps key={open.purchase.id} purchase={open.purchase} existing={open.existing} onChange={() => setOpen(null)} />;

  if (payment.paid) return <PaidResult paid={payment.paid} />;

  if (maxTickets === 0) {
    return (
      <Notice tone="info" title="Alcanzaste el máximo de participaciones">
        Ya tienes todos los boletos permitidos para este sorteo (incluidos los pagos en revisión).
      </Notice>
    );
  }

  if (paymentMethods.length === 0 && !balanceCents) {
    return <Notice tone="warning">Por ahora no hay métodos de pago disponibles para sorteos. Vuelve a intentarlo más tarde.</Notice>;
  }

  return (
    <div>
        <div className="space-y-5">
          <div>
            <p id="tickets-label" className="text-sm font-semibold">¿Cuántos boletos quieres?</p>
            <div className="mt-2 flex items-center gap-3" role="group" aria-labelledby="tickets-label">
              <Button variant="secondary" size="icon" onClick={() => setTickets((value) => Math.max(1, value - 1))} disabled={tickets <= 1} aria-label="Quitar un boleto">
                <Minus aria-hidden />
              </Button>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={maxTickets}
                value={tickets}
                onChange={(event) => setTickets(Math.min(maxTickets, Math.max(1, Math.floor(Number(event.target.value) || 1))))}
                className="h-12 w-20 rounded-xl border border-[color:var(--border-strong)] bg-[color:var(--card)] text-center text-xl font-bold tabular-nums"
                aria-label="Cantidad de boletos"
              />
              <Button variant="secondary" size="icon" onClick={() => setTickets((value) => Math.min(maxTickets, value + 1))} disabled={tickets >= maxTickets} aria-label="Agregar un boleto">
                <Plus aria-hidden />
              </Button>
            </div>
            {quickPicks.length > 1 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {quickPicks.map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setTickets(value)}
                    className={cn(
                      'min-h-11 min-w-11 rounded-lg border px-3 text-sm font-semibold',
                      tickets === value ? 'border-[color:var(--accent)] text-[color:var(--accent-text)]' : 'border-[color:var(--border)] hover:border-[color:var(--border-strong)]',
                    )}
                  >
                    {value}
                  </button>
                ))}
              </div>
            )}
            {remainingAllowance !== null && (
              <p className="mt-2 text-xs text-[color:var(--muted-foreground)]">Puedes pedir hasta {plural(maxTickets, 'boleto')} más en este sorteo.</p>
            )}
          </div>

          <DiscountField id="discount-code" mine={myDiscounts} discounts={discounts} check={(code) => previewRaffleDiscount(raffleId, tickets, code)} />

          <dl className="space-y-2 rounded-xl bg-[color:var(--muted)]/50 p-4 text-sm">
            <div className="flex justify-between"><dt>{tickets} × {formatPrice(ticketPrice)}</dt><dd className="tabular-nums">{formatPrice(subtotalCents / 100)}</dd></div>
            <DiscountRows mine={myDiscounts} discounts={discounts} />
            <div className="flex justify-between border-t border-[color:var(--border)] pt-2 text-base font-bold"><dt>Total a pagar</dt><dd className="tabular-nums">{formatPrice(discounts.totalCents / 100)}</dd></div>
          </dl>

          <PaymentOptions payment={payment} name="method" />
          <PaymentButton payment={payment} onStarted={(purchase, existing) => setOpen({ purchase, existing })} />
        </div>
    </div>
  );
}
