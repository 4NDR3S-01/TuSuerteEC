import { formatPrice } from '../../lib/raffle/labels';
import { projectedProfit, suggestedMinTickets } from '../../lib/raffle/goal';
import { Button, Field, Input } from '../ui/kit';
import { LockedField } from './raffle-form/locked-field';

type Values = { prize_cost: string; extra_costs: string; min_tickets: string; min_amount: string; ticket_price: string };
type Props = { values: Values; ticketsSold: number; errors?: Partial<Record<keyof Values, string>>; /** Motivo por el que la meta ya no se puede cambiar */ goalLocked?: string; amountLocked?: string; onChange: (key: 'prize_cost' | 'extra_costs' | 'min_tickets' | 'min_amount', value: string) => void };

/** Calculadora interna: cuánto vender para cubrir los costos y cuánto queda de ganancia */
export function RaffleCosts({ values, ticketsSold, errors = {}, goalLocked, amountLocked, onChange }: Props) {
  const ticketPrice = Number(values.ticket_price) || 0;
  const costs = (Number(values.prize_cost) || 0) + (Number(values.extra_costs) || 0);
  const goal = Number(values.min_tickets) || 0;
  const money = Number(values.min_amount) || 0;
  const suggested = suggestedMinTickets(costs, ticketPrice);
  const profit = (tickets: number) => formatPrice(projectedProfit({ tickets, ticketPrice, costs }));

  return (
    <fieldset className="grid gap-4 rounded-2xl border border-[color:var(--border)] p-4 sm:col-span-2 sm:grid-cols-2">
      <legend className="px-1 text-sm font-semibold">Costos y meta</legend>
      <p className="text-xs text-[color:var(--muted-foreground)] sm:col-span-2">Solo lo ve el administrador. El sorteo se realiza si cumple las dos metas. El público ve solo un porcentaje: el de la que va más atrasada.</p>
      <Field label="Costo del premio (USD)" htmlFor="rf-cost" error={errors.prize_cost}>
        <Input id="rf-cost" type="number" min={0} step="0.01" value={values.prize_cost} onChange={(event) => onChange('prize_cost', event.target.value)} />
      </Field>
      <Field label="Otros gastos (USD)" htmlFor="rf-extra" hint="Entrega, publicidad, impuestos" error={errors.extra_costs}>
        <Input id="rf-extra" type="number" min={0} step="0.01" value={values.extra_costs} onChange={(event) => onChange('extra_costs', event.target.value)} />
      </Field>
      {goalLocked ? (
        <LockedField label="Meta de boletos" value={values.min_tickets || 'Sin meta'} reason={goalLocked} />
      ) : (
        <Field label="Meta de boletos" htmlFor="rf-min" hint="Si no se alcanza, se posterga una vez y luego se cancela" error={errors.min_tickets} required>
          <Input id="rf-min" type="number" min={1} step={1} value={values.min_tickets} aria-invalid={Boolean(errors.min_tickets)} onChange={(event) => onChange('min_tickets', event.target.value)} />
        </Field>
      )}
      {amountLocked ? (
        <LockedField label="Meta de dinero" value={money > 0 ? formatPrice(money) : 'Sin meta'} reason={amountLocked} />
      ) : (
        <Field label="Meta de dinero (USD)" htmlFor="rf-min-amount" hint="Lo que recibes de verdad: sin descuentos ni devoluciones" error={errors.min_amount} required>
          <Input id="rf-min-amount" type="number" inputMode="decimal" min={0.01} step="0.01" value={values.min_amount} aria-invalid={Boolean(errors.min_amount)} onChange={(event) => onChange('min_amount', event.target.value)} />
        </Field>
      )}
      {suggested > 0 && (
        <div className="space-y-2 rounded-xl bg-[color:var(--muted)] p-3 text-sm sm:col-span-2">
          <p className="flex flex-wrap items-center justify-between gap-2">
            <span>Con <strong>{suggested}</strong> boletos cubres los {formatPrice(costs)} de costos. Todo lo que vendas después es ganancia.</span>
            {!goalLocked && !amountLocked && (goal !== suggested || money !== costs) && (
              <Button type="button" size="sm" variant="secondary" onClick={() => { onChange('min_tickets', String(suggested)); onChange('min_amount', String(costs)); }}>Usar como metas</Button>
            )}
          </p>
          {goal > 0 && <p>Ganancia al llegar a la meta: <strong>{profit(goal)}</strong></p>}
          {(money > 0 ? money < costs : goal > 0 && goal < suggested) && <p className="font-medium text-[color:var(--danger)]">Con estas metas el sorteo se realizaría aunque pierdas dinero.</p>}
          {ticketsSold > 0 && <p>Con los {ticketsSold} boletos vendidos hasta ahora: <strong>{profit(ticketsSold)}</strong></p>}
          <p className="text-xs text-[color:var(--muted-foreground)]">Los boletos se calculan a precio completo. La meta de dinero sí toma en cuenta los descuentos.</p>
        </div>
      )}
    </fieldset>
  );
}
