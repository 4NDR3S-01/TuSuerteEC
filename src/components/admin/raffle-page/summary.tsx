import Link from 'next/link';
import type { ReactNode } from 'react';
import type { RaffleSummary } from '../../../lib/queries/raffle-detail';
import { ENTRY_MODES, formatDateTime, formatPrice } from '../../../lib/raffle/labels';
import { cn } from '../../../lib/utils';
import { GoalProgress } from '../../raffles/goal-progress';
import { Notice } from '../../ui/kit';

const EVENT_STATUS: Record<string, string> = { scheduled: 'Programada', live: 'En vivo', completed: 'Terminada', canceled: 'Cancelada' };

function Rows({ title, rows }: { title: string; rows: Array<[string, ReactNode]> }) {
  return (
    <section>
      <h2 className="text-sm font-bold">{title}</h2>
      <dl className="mt-2 divide-y divide-[color:var(--border)] border-y border-[color:var(--border)] text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 py-2.5">
            <dt className="text-[color:var(--muted-foreground)]">{label}</dt>
            <dd className="text-right font-semibold [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const OUTCOME = {
  draw: () => 'Se cumple lo necesario: el sorteo se realizaría.',
  postpone: (days: number) => `No alcanza: se postergaría ${days} ${days === 1 ? 'día' : 'días'}, una sola vez.`,
  cancel: () => 'No alcanza y ya se postergó una vez: se cancelaría y habría que devolver el dinero.',
};

function Closing({ outcome, pending, postponeDays }: NonNullable<RaffleSummary['closing']>) {
  return (
    <Notice tone={outcome === 'draw' ? 'success' : outcome === 'postpone' ? 'warning' : 'danger'} title="Si la venta cerrara ahora">
      {OUTCOME[outcome](postponeDays)}{pending > 0 && ` Sin contar ${pending === 1 ? '1 pago' : `${pending} pagos`} en revisión.`}
    </Notice>
  );
}

/** Las dos metas por separado. Las cantidades solo las ve administración. */
function Goals({ finance, percent }: { finance: NonNullable<RaffleSummary['finance']>; percent: number | null }) {
  const goals = [
    ...(finance.minTickets ? [{ label: 'Boletos comprados', current: finance.goalTickets, min: finance.minTickets, text: `${finance.goalTickets} de ${finance.minTickets}` }] : []),
    ...(finance.minAmount ? [{ label: 'Dinero', current: finance.goalAmount, min: finance.minAmount, text: `${formatPrice(finance.goalAmount)} de ${formatPrice(finance.minAmount)}` }] : []),
  ];
  if (goals.length === 0) return null;
  return (
    <div className="space-y-4">
      {goals.map(({ label, current, min, text }) => (
        <div key={label} className="space-y-1.5">
          <p className="flex justify-between gap-3 text-sm"><span className="font-semibold">{label}</span><span className="tabular-nums">{text}</span></p>
          <div role="progressbar" aria-label={`Meta: ${label}`} aria-valuemin={0} aria-valuemax={min} aria-valuenow={Math.max(0, Math.min(current, min))} aria-valuetext={text} className="h-2 overflow-hidden rounded-full bg-[color:var(--muted)]">
            <div className={cn('h-full rounded-full', current >= min ? 'bg-[color:var(--success)]' : 'bg-[color:var(--accent)]')} style={{ width: `${Math.max(0, Math.min(100, (current / min) * 100))}%` }} />
          </div>
        </div>
      ))}
      <p className="text-sm text-[color:var(--muted-foreground)]">{goals.length > 1 && 'Tienen que cumplirse las dos. '}Estas cantidades solo las ves tú; {`el público ve ${percent}\u00a0% de la meta.`}{finance.minAmount !== null && ' El dinero va sin descuentos ni devoluciones.'}</p>
    </div>
  );
}

const days = (value: number | null) => (value === null ? 'El plazo de Ajustes' : `${value} ${value === 1 ? 'día' : 'días'}`);

export function RaffleSummaryView({ summary, eventsHref }: { summary: RaffleSummary; eventsHref: string }) {
  const { finance, event } = summary;
  const ended = ['completed', 'canceled'].includes(summary.status);
  return (
    <div className="grid gap-x-12 gap-y-9 lg:grid-cols-2">
      <div className="space-y-9">
        <section className="space-y-5">
          <h2 className="sr-only">Avance</h2>
          <dl className="grid grid-cols-3 gap-4">
            {([['Boletos vendidos', summary.sold], ['Por planes', summary.free], ['Participantes', summary.participants]] as const).map(([label, value]) => (
              <div key={label}>
                <dt className="text-sm text-[color:var(--muted-foreground)]">{label}</dt>
                <dd className="font-display text-3xl font-extrabold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          {finance ? <Goals finance={finance} percent={summary.goalPercent} /> : <GoalProgress percent={summary.goalPercent} />}
          {summary.closing && <Closing {...summary.closing} />}
        </section>
        {finance && (
          <Rows
            title="Dinero"
            rows={[
              ['Recibido', formatPrice(finance.received)],
              ['Devoluciones', formatPrice(-finance.refunds)],
              ['Costos', finance.costs > 0 ? formatPrice(-finance.costs) : 'Sin registrar'],
              [finance.profit < 0 ? 'Falta para cubrir los costos' : 'Ganancia', formatPrice(Math.abs(finance.profit))],
            ]}
          />
        )}
        <Rows
          title="Transmisión"
          rows={event
            ? [[event.title, EVENT_STATUS[event.status] ?? event.status], ['Empieza', formatDateTime(event.start_at)], ['Visible al público', event.is_visible ? 'Sí' : 'No']]
            : [['Este sorteo no tiene transmisión', ended ? '—' : <Link key="new" href={eventsHref} className="underline">Crear transmisión</Link>]]}
        />
      </div>
      <div className="space-y-9">
        <Rows title="Fechas (hora de Ecuador)" rows={[['Abre', formatDateTime(summary.start_date)], ['Cierra la venta', formatDateTime(summary.end_date)], ['Se sortea', formatDateTime(summary.draw_date)]]} />
        <Rows
          title="Reglas"
          rows={[
            ['Modalidad', ENTRY_MODES[summary.entry_mode]?.label ?? summary.entry_mode],
            ['Precio por boleto', summary.ticket_price ? formatPrice(summary.ticket_price) : 'Sin venta'],
            ['Ganadores', summary.total_winners],
            ['Máximo por persona', summary.max_entries_per_user ?? 'Sin límite'],
            ['Tiempo para revisar pagos', summary.review_hours === null ? 'El plazo de Ajustes' : `${summary.review_hours} horas`],
            ['Si no llega a la meta, se posterga', days(summary.postpone_days)],
            ['Tiempo para aceptar el premio', days(summary.claim_days)],
          ]}
        />
        {(summary.description || summary.terms) && (
          <section className="space-y-3 text-sm">
            <h2 className="font-bold">Textos</h2>
            {summary.description && <p className="whitespace-pre-line text-[color:var(--muted-foreground)] [overflow-wrap:anywhere]">{summary.description}</p>}
            {summary.terms && <p className="whitespace-pre-line text-[color:var(--muted-foreground)] [overflow-wrap:anywhere]"><strong className="text-[color:var(--foreground)]">Condiciones adicionales.</strong> {summary.terms}</p>}
          </section>
        )}
      </div>
    </div>
  );
}
