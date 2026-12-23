import { Check } from 'lucide-react';
import { STAGES, type StageInfo } from '../../lib/raffle/stage';
import { cn } from '../../lib/utils';
import { Notice } from '../ui/kit';

/** Recorrido del sorteo de principio a fin: el mismo en la ficha, la bandeja y el panel del participante */
export function StageLine({ info, compact = false, participant = false, className }: { info: StageInfo; compact?: boolean; /** El borrador es interno: a quien participa no le dice nada */ participant?: boolean; className?: string }) {
  return (
    <div className={cn('space-y-4', className)}>
      {info.notice && !compact && <Notice tone={info.notice.tone}>{info.notice.text}</Notice>}
      <ol className="flex gap-1.5" aria-label="Etapas del sorteo">
        {STAGES.filter((stage) => !participant || stage.key !== 'draft').map((stage) => {
          const isCurrent = info.current === stage.key && !info.done.includes(stage.key);
          const isDone = info.done.includes(stage.key);
          return (
            <li key={stage.key} aria-current={isCurrent ? 'step' : undefined} className={cn('min-w-0 flex-1', isCurrent && 'flex-[1.8] sm:flex-1')}>
              <span
                aria-hidden
                className={cn('block rounded-full', compact ? 'h-1' : 'h-1.5', isCurrent ? 'bg-[color:var(--accent)]' : isDone ? 'bg-[color:var(--success)]' : 'bg-[color:var(--border-strong)]')}
              />
              <span
                className={cn(
                  'mt-1.5 items-center gap-1 text-xs',
                  compact ? 'sr-only' : isCurrent ? 'flex' : 'sr-only sm:not-sr-only sm:mt-1.5 sm:flex',
                  isCurrent ? 'font-bold text-[color:var(--foreground)]' : 'text-[color:var(--muted-foreground)]',
                )}
              >
                {isDone && <Check className="size-3 shrink-0 text-[color:var(--success)]" aria-hidden />}
                <span className="truncate">{stage.label}</span>
                <span className="sr-only">{isDone ? ' (cumplida)' : isCurrent ? ' (etapa actual)' : ' (pendiente)'}</span>
              </span>
            </li>
          );
        })}
      </ol>
      {!compact && (
        <dl className={cn('grid gap-3 text-sm', info.next && 'sm:grid-cols-2')}>
          <div>
            <dt className="text-xs text-[color:var(--muted-foreground)]">Ahora</dt>
            <dd className="font-semibold">{info.now}</dd>
          </div>
          {info.next && (
            <div>
              <dt className="text-xs text-[color:var(--muted-foreground)]">Después</dt>
              <dd>{info.next}</dd>
            </div>
          )}
        </dl>
      )}
    </div>
  );
}
