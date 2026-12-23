import { cn } from '../../lib/utils';

type Props = {
  percent: number | null;
  /** Con los datos de postergación explica qué pasa si no se alcanza la meta */
  rule?: { postponeDays: number; postponed: boolean };
  className?: string;
};

/** Avance de la meta mínima. Solo muestra el porcentaje, nunca cantidades. */
export function GoalProgress({ percent, rule, className }: Props) {
  if (percent === null) return null;
  const reached = percent >= 100;
  return (
    <div className={cn('space-y-2', className)}>
      <p className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-semibold">{reached ? 'Meta alcanzada' : `${percent} % de la meta`}</span>
        {rule && <span className="text-xs text-[color:var(--muted-foreground)]">{reached ? 'El sorteo se realizará' : 'para realizar el sorteo'}</span>}
      </p>
      <div
        role="progressbar"
        aria-label="Avance de la meta del sorteo"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-2 overflow-hidden rounded-full bg-[color:var(--muted)]"
      >
        <div className={cn('h-full rounded-full', reached ? 'bg-[color:var(--success)]' : 'bg-[color:var(--accent)]')} style={{ width: `${percent}%` }} />
      </div>
      {rule && !reached && (
        <p className="text-xs text-[color:var(--muted-foreground)]">
          {rule.postponed
            ? 'Este sorteo ya se postergó una vez. Si no se alcanza la meta, se cancela y devolvemos el dinero.'
            : `Si no se alcanza la meta, el sorteo se posterga una vez ${rule.postponeDays} días. Si tampoco se alcanza, se cancela y devolvemos el dinero.`}
        </p>
      )}
    </div>
  );
}
