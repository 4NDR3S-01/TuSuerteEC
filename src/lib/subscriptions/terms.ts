import { Prisma } from '@prisma/client';

/** Lo que la persona compra: queda guardado en su pago y no cambia aunque después se edite el plan */
export type PlanTerms = { name: string; interval: string; max_concurrent_raffles: number | null };

export const planTerms = (plan: PlanTerms): PlanTerms => ({ name: plan.name, interval: plan.interval, max_concurrent_raffles: plan.max_concurrent_raffles });

/** Condiciones guardadas en el pago. Los pagos anteriores no las tienen: usan el plan vigente. */
export function purchasedTerms(metadata: Record<string, unknown>, plan: PlanTerms): PlanTerms {
  const saved = metadata.plan_terms as Partial<PlanTerms> | undefined;
  if (!saved || typeof saved.name !== 'string' || typeof saved.interval !== 'string') return planTerms(plan);
  return { name: saved.name, interval: saved.interval, max_concurrent_raffles: typeof saved.max_concurrent_raffles === 'number' ? saved.max_concurrent_raffles : null };
}

/** Período comprado que corre en `now`, para incluirlo al leer una suscripción */
export const currentPeriod = (now: Date) =>
  ({ where: { starts_at: { lte: now }, ends_at: { gt: now } }, orderBy: { starts_at: 'desc' }, take: 1, select: { max_concurrent_raffles: true } }) satisfies Prisma.subscriptions$periodsArgs;

type WithLimits = { periods: Array<{ max_concurrent_raffles: number | null }>; plans: { max_concurrent_raffles: number | null } | null };

/** Sorteos a la vez que permite lo comprado. Sin período guardado vale el plan. */
export const concurrentLimit = ({ periods: [period], plans }: WithLimits): number | null => (period ?? plans)?.max_concurrent_raffles ?? null;
