'use client';

import { useState } from 'react';
import type { PaymentMethod } from '../../lib/payments/types';
import { startPlanPurchaseAction } from '../../lib/actions/purchases';
import { previewPlanDiscount } from '../../lib/actions/subscriptions';
import type { Purchase } from '../../lib/payments/purchase';
import { formatDate, formatPrice } from '../../lib/raffle/labels';
import { toCents } from '../../lib/payments/money';
import { DiscountField, DiscountRows, useDiscounts, type MyDiscounts } from './discount-field';
import { PaidResult, PaymentButton, PaymentOptions, usePayment } from './payment-choice';
import { PurchaseSteps } from './purchase-steps';
import { Notice } from '../ui/kit';
import { Modal } from '../ui/dialog';

type PlanLite = {
  id: string;
  name: string;
  price: number;
  currency: string;
  interval: string;
  description?: string | null;
};

type ManualSubscriptionModalProps = {
  plan: PlanLite;
  paymentMethods: PaymentMethod[];
  myDiscounts: MyDiscounts;
  /** Saldo disponible; `null` si no se puede pagar con saldo */
  balanceCents: number | null;
  isRenewal?: boolean;
  /** Cuándo empezaría, si ya hay un plan pagado */
  startsAt?: string | null;
  /** Compra de este plan sin terminar */
  current?: Purchase | null;
  onClose: () => void;
  onSuccess?: () => void;
};

/** Compra de un plan: código y método. Al continuar, la compra queda registrada y siguen sus pasos. */
export default function ManualSubscriptionModal({ plan, paymentMethods, myDiscounts, balanceCents, isRenewal, startsAt = null, current = null, onClose, onSuccess }: ManualSubscriptionModalProps) {
  const discounts = useDiscounts({ subtotalCents: toCents(plan.price), mine: myDiscounts });
  const [open, setOpen] = useState<{ purchase: Purchase; existing: boolean } | null>(current ? { purchase: current, existing: true } : null);

  const payment = usePayment({
    methods: paymentMethods, balanceCents, totalCents: discounts.totalCents,
    start: (how) => startPlanPurchaseAction(plan.id, { ...how, amount: discounts.totalCents / 100, ...discounts.input }),
  });
  const done = () => (onSuccess ? onSuccess() : onClose());

  // Lo importante ya queda guardado en el servidor: no pregunta al cerrar
  return (
    <Modal
      title={`${isRenewal ? 'Renovar' : 'Suscribirme a'} ${plan.name}`}
      description={`${formatPrice(plan.price, plan.currency)} por ${plan.interval === 'year' ? 'año' : 'mes'} · sin cobros automáticos`}
      busy={payment.submitting}
      guard={false}
      onClose={payment.paid ? done : onClose}
    >
        {payment.paid ? <PaidResult paid={payment.paid} onDone={done} /> : open ? (
          <div>
            <PurchaseSteps key={open.purchase.id} purchase={open.purchase} existing={open.existing} onChange={() => setOpen(null)} onDone={done} />
          </div>
        ) : paymentMethods.length === 0 && !balanceCents ? (
          <Notice tone="warning" >Aún no hay métodos de pago habilitados para planes. Intenta más tarde.</Notice>
        ) : (
          <div className="space-y-5">
            {startsAt && <Notice tone="info">{isRenewal ? 'El nuevo período' : 'Este plan'} empezará el {formatDate(startsAt)}, cuando termine lo que ya pagaste. No pierdes ningún día.</Notice>}

            <DiscountField id="plan-code" mine={myDiscounts} discounts={discounts} check={(code) => previewPlanDiscount(plan.id, code)} />

            <dl className="space-y-2 rounded-xl bg-[color:var(--muted)]/50 p-4 text-sm">
              {discounts.cents > 0 && <div className="flex justify-between"><dt>Plan {plan.name}</dt><dd className="tabular-nums">{formatPrice(plan.price, plan.currency)}</dd></div>}
              <DiscountRows mine={myDiscounts} discounts={discounts} currency={plan.currency} />
              <div className="flex justify-between text-base font-bold"><dt>Total a pagar</dt><dd className="tabular-nums">{formatPrice(discounts.totalCents / 100, plan.currency)}</dd></div>
            </dl>
            <PaymentOptions payment={payment} name="plan-method" />
            <PaymentButton payment={payment} onStarted={(purchase, existing) => setOpen({ purchase, existing })} />
          </div>
        )}
    </Modal>
  );
}
