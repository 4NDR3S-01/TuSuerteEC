import { Check } from 'lucide-react';
import { ButtonLink } from '../ui/kit';
import { formatPrice } from '../../lib/raffle/labels';

export type PublicPlan = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  currency: string;
  interval: string;
  benefits: unknown;
  max_concurrent_raffles: number | null;
  show_raffles_limit: boolean;
  raffles_limit_message: string | null;
  is_featured: boolean;
};

/** Planes con su precio y condiciones reales, unidos como los boletos de un talonario */
export function PlansGrid({ plans, ctaHref = '/app/planes' }: { plans: PublicPlan[]; ctaHref?: string }) {
  return (
    <div className="plan-strip">
      {plans.map((plan) => {
        const benefits = Array.isArray(plan.benefits) ? (plan.benefits as string[]) : [];
        const limit = plan.max_concurrent_raffles ? `Hasta ${plan.max_concurrent_raffles} sorteos a la vez` : 'Sin límite de sorteos a la vez';
        return (
          <article key={plan.id} className={`flex flex-col p-7 sm:p-9 ${plan.is_featured ? 'bg-[color:var(--sky)]' : 'bg-[color:var(--card)]'}`}>
            <h3 className="text-2xl font-extrabold">{plan.name}</h3>
            <p className="mt-1 text-sm">{plan.is_featured ? 'El que recomendamos' : plan.description}</p>
            <p className="mt-6 flex items-end gap-2">
              <span className="ticket-number text-7xl leading-[0.8]">{formatPrice(plan.price, plan.currency)}</span>
              <span className="text-sm">al {plan.interval === 'year' ? 'año' : 'mes'}</span>
            </p>
            <ul className="mt-8 flex-1 space-y-3">
              {[...benefits, limit].map((benefit) => (
                <li key={benefit} className="flex gap-3">
                  <Check className="mt-1 size-4 shrink-0" strokeWidth={3} aria-hidden /> <span>{benefit}</span>
                </li>
              ))}
            </ul>
            <ButtonLink href={ctaHref} variant={plan.is_featured ? 'primary' : 'secondary'} size="lg" className="mt-8 rounded-full" block>Elegir {plan.name}</ButtonLink>
          </article>
        );
      })}
    </div>
  );
}
