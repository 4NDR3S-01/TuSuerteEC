'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CalendarCheck2, Check, Clock, Sparkles } from 'lucide-react';
import type { MyDiscounts } from '../payments/discount-field';
import ManualSubscriptionModal from '../payments/manual-subscription-modal';
import type { PaymentMethod } from '../../lib/payments/types';
import type { Purchase } from '../../lib/payments/purchase';
import { formatDate, formatDateTime, formatPrice } from '../../lib/raffle/labels';
import { Badge, Button, Card, Notice, SectionHeader } from '../ui/kit';

type Plan = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  currency: string;
  interval: string;
  benefits: unknown;
  is_featured: boolean;
  max_concurrent_raffles: number | null;
};

type Props = {
  plans: Plan[];
  activeSubscription: { planId: string | null; planName: string; periodEnd: string } | null;
  /** Cuándo empieza lo que se compre ahora, si ya hay un plan pagado */
  startsAt: string | null;
  upcoming: Array<{ id: string; name: string; start: string; end: string }>;
  /** Compra de un plan sin terminar */
  unfinished: { planId: string; purchase: Purchase } | null;
  hasPendingRequest: boolean;
  paymentMethods: PaymentMethod[];
  myDiscounts: MyDiscounts;
  balanceCents: number | null;
};

export function PlansPage({ plans, activeSubscription, startsAt, upcoming, unfinished, hasPendingRequest, paymentMethods, myDiscounts, balanceCents }: Props) {
  const router = useRouter();
  const [selected, setSelected] = useState<Plan | null>(null);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <SectionHeader as="h1" title="Planes" description="Con un plan activo participas automáticamente en los sorteos para suscriptores. Se paga por período y no se renueva solo." />

      {activeSubscription && (
        <Notice tone="success" icon={CalendarCheck2} title={`Tu plan ${activeSubscription.planName} está activo`}>
          Vigente hasta el {formatDate(activeSubscription.periodEnd)}. Si pagas otro período u otro plan ahora, empezará cuando termine lo que ya pagaste.
        </Notice>
      )}
      {upcoming.map((plan) => (
        <Notice key={plan.id} tone="info" icon={CalendarCheck2} title={`Tu plan ${plan.name} empieza el ${formatDate(plan.start)}`}>Ya está pagado. Termina el {formatDate(plan.end)}.</Notice>
      ))}
      {unfinished && (
        <Notice tone="warning" icon={Clock} title={`Termina tu compra: ${unfinished.purchase.concept}`}>
          Sube el comprobante hasta el {formatDateTime(unfinished.purchase.expiresAt)}. <Link href={`/app/pagos/${unfinished.purchase.id}`} className="font-semibold underline">Continuar</Link>
        </Notice>
      )}
      {hasPendingRequest && (
        <Notice tone="warning" icon={Clock} title="Tienes una solicitud en revisión">
          Te avisaremos cuando verifiquemos tu pago. Mientras tanto no puedes enviar otra solicitud de plan.
        </Notice>
      )}

      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {plans.map((plan) => {
          const benefits = Array.isArray(plan.benefits) ? (plan.benefits as string[]) : [];
          const isCurrent = activeSubscription?.planId === plan.id;
          return (
            <Card key={plan.id} className={`relative flex flex-col p-6 ${plan.is_featured ? 'ring-2 ring-[color:var(--accent)]' : ''}`}>
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-lg font-bold">{plan.name}</h2>
                {isCurrent ? <Badge tone="success">Tu plan</Badge> : plan.is_featured ? <Badge tone="accent"><Sparkles aria-hidden /> Recomendado</Badge> : null}
              </div>
              {plan.description && <p className="mt-1 text-sm text-[color:var(--muted-foreground)]">{plan.description}</p>}
              <p className="mt-4 flex items-baseline gap-1">
                <span className="font-display text-4xl font-extrabold tabular-nums">{formatPrice(plan.price, plan.currency)}</span>
                <span className="text-sm text-[color:var(--muted-foreground)]">/ {plan.interval === 'year' ? 'año' : 'mes'}</span>
              </p>
              <ul className="mt-5 flex-1 space-y-2.5 text-sm">
                {benefits.map((benefit) => (
                  <li key={benefit} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-[color:var(--success)]" aria-hidden /> {benefit}</li>
                ))}
                <li className="flex gap-2 text-[color:var(--muted-foreground)]">
                  <Check className="mt-0.5 size-4 shrink-0 text-[color:var(--success)]" aria-hidden />
                  {plan.max_concurrent_raffles ? `Hasta ${plan.max_concurrent_raffles} sorteos a la vez` : 'Sin límite de sorteos simultáneos'}
                </li>
              </ul>
              <Button
                className="mt-6"
                block
                variant={plan.is_featured || isCurrent ? 'primary' : 'secondary'}
                disabled={hasPendingRequest}
                onClick={() => setSelected(plan)}
              >
                {isCurrent ? 'Renovar' : activeSubscription ? 'Cambiar a este plan' : 'Suscribirme'}
              </Button>
              {startsAt && !isCurrent && (
                <p className="mt-2 text-xs text-[color:var(--muted-foreground)]">Empezaría el {formatDate(startsAt)}, cuando termine lo que ya pagaste.</p>
              )}
            </Card>
          );
        })}
      </div>

      {selected && (
        <ManualSubscriptionModal
          plan={selected}
          isRenewal={activeSubscription?.planId === selected.id}
          startsAt={startsAt}
          current={unfinished?.planId === selected.id ? unfinished.purchase : null}
          paymentMethods={paymentMethods}
          myDiscounts={myDiscounts}
          balanceCents={balanceCents}
          onClose={() => setSelected(null)}
          onSuccess={() => {
            setSelected(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
