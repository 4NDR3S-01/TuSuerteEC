'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { PaymentMethod } from '../../lib/payments/types';
import { startPlanPurchaseAction, type PurchaseResult } from '../../lib/actions/purchases';
import { previewPlanDiscount } from '../../lib/actions/subscriptions';
import type { Purchase } from '../../lib/payments/purchase';
import { formatDate, formatPrice } from '../../lib/raffle/labels';
import { toCents } from '../../lib/payments/money';
import { DiscountField, DiscountRows, useDiscounts, type MyDiscounts } from './discount-field';
import { PurchaseSteps } from './purchase-steps';
import { Button, Notice } from '../ui/kit';
import { Modal } from '../ui/dialog';
import { cn } from '../../lib/utils';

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
  isRenewal?: boolean;
  /** Cuándo empezaría, si ya hay un plan pagado */
  startsAt?: string | null;
  /** Compra de este plan sin terminar */
  current?: Purchase | null;
  onClose: () => void;
  onSuccess?: () => void;
};

/** Compra de un plan: código y método. Al continuar, la compra queda registrada y siguen sus pasos. */
export default function ManualSubscriptionModal({ plan, paymentMethods, myDiscounts, isRenewal, startsAt = null, current = null, onClose, onSuccess }: ManualSubscriptionModalProps) {
  const [methodId, setMethodId] = useState(paymentMethods[0]?.id ?? '');
  const discounts = useDiscounts({ subtotalCents: toCents(plan.price), mine: myDiscounts });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<{ purchase: Purchase; existing: boolean } | null>(current ? { purchase: current, existing: true } : null);

  const start = async () => {
    setError(null);
    setSubmitting(true);
    const result = await startPlanPurchaseAction(plan.id, { paymentMethodId: methodId, amount: discounts.totalCents / 100, ...discounts.input })
      .catch(() => ({ success: false, error: 'No hay conexión. Vuelve a intentarlo.' }) as PurchaseResult);
    setSubmitting(false);
    if (!result.success || !result.purchase) return setError(result.error ?? 'No pudimos registrar tu compra.');
    setOpen({ purchase: result.purchase, existing: Boolean(result.existing) });
  };

  // Lo importante ya queda guardado en el servidor: no pregunta al cerrar
  return (
    <Modal
      title={`${isRenewal ? 'Renovar' : 'Suscribirme a'} ${plan.name}`}
      description={`${formatPrice(plan.price, plan.currency)} por ${plan.interval === 'year' ? 'año' : 'mes'} · sin cobros automáticos`}
      busy={submitting}
      guard={false}
      onClose={onClose}
    >
        {open ? (
          <div>
            <PurchaseSteps key={open.purchase.id} purchase={open.purchase} existing={open.existing} onChange={() => setOpen(null)} onDone={() => (onSuccess ? onSuccess() : onClose())} />
          </div>
        ) : paymentMethods.length === 0 ? (
          <Notice tone="warning" >Aún no hay métodos de pago habilitados para planes. Intenta más tarde.</Notice>
        ) : (
          <div className="space-y-5">
            {startsAt && <Notice tone="info">{isRenewal ? 'El nuevo período' : 'Este plan'} empezará el {formatDate(startsAt)}, cuando termine lo que ya pagaste. No pierdes ningún día.</Notice>}

            <DiscountField id="plan-code" mine={myDiscounts} discounts={discounts} check={(code) => previewPlanDiscount(plan.id, code)} />

            {paymentMethods.length > 1 && (
              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold">Método de pago</legend>
                {paymentMethods.map((item) => (
                  <label key={item.id} className={cn('flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm', item.id === methodId ? 'border-[color:var(--accent)] bg-[color:var(--accent-soft)]' : 'border-[color:var(--border)]')}>
                    <input type="radio" name="plan-method" checked={item.id === methodId} onChange={() => setMethodId(item.id)} className="accent-[color:var(--accent)]" />
                    <span className="font-semibold">{item.name}</span>
                  </label>
                ))}
              </fieldset>
            )}

            <dl className="space-y-2 rounded-xl bg-[color:var(--muted)]/50 p-4 text-sm">
              {discounts.cents > 0 && <div className="flex justify-between"><dt>Plan {plan.name}</dt><dd className="tabular-nums">{formatPrice(plan.price, plan.currency)}</dd></div>}
              <DiscountRows mine={myDiscounts} discounts={discounts} currency={plan.currency} />
              <div className="flex justify-between text-base font-bold"><dt>Total a pagar</dt><dd className="tabular-nums">{formatPrice(discounts.totalCents / 100, plan.currency)}</dd></div>
            </dl>
            {error && <p role="alert" className="text-sm font-medium text-[color:var(--danger)]">{error}</p>}
            <Button size="lg" block onClick={start} disabled={submitting}>{submitting && <Loader2 className="animate-spin" aria-hidden />} Continuar al pago</Button>
            <p className="text-xs text-[color:var(--muted-foreground)]">Guardamos tu compra y te mostramos la cuenta para transferir.</p>
          </div>
        )}
    </Modal>
  );
}
