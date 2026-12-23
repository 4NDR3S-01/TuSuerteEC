import { formatPrice } from '../../lib/raffle/labels';
import { projectedProfit, suggestedMinTickets } from '../../lib/raffle/goal';
import { Button, Field, Input } from '../ui/kit';

type Values = { prize_cost: string; extra_costs: string; min_tickets: string; ticket_price: string };
type Props = { values: Values; ticketsSold: number; onChange: (key: 'prize_cost' | 'extra_costs' | 'min_tickets', value: string) => void };

/** Calculadora interna: cuánto vender para cubrir los costos y cuánto queda de ganancia */
export function RaffleCosts({ values, ticketsSold, onChange }: Props) {
  const ticketPrice = Number(values.ticket_price) || 0;
  const costs = (Number(values.prize_cost) || 0) + (Number(values.extra_costs) || 0);
  const goal = Number(values.min_tickets) || 0;
  const suggested = suggestedMinTickets(costs, ticketPrice);
  const profit = (tickets: number) => formatPrice(projectedProfit({ tickets, ticketPrice, costs }));

  return (
    <fieldset className="grid gap-4 rounded-2xl border border-[color:var(--border)] p-4 sm:col-span-2 sm:grid-cols-3">
      <legend className="px-1 text-sm font-semibold">Costos y meta</legend>
      <p className="text-xs text-[color:var(--muted-foreground)] sm:col-span-3">Solo lo ve el administrador. El público ve únicamente el porcentaje de avance de la meta.</p>
      <Field label="Costo del premio (USD)" htmlFor="rf-cost">
        <Input id="rf-cost" type="number" min={0} step="0.01" value={values.prize_cost} onChange={(event) => onChange('prize_cost', event.target.value)} />
      </Field>
      <Field label="Otros gastos (USD)" htmlFor="rf-extra" hint="Entrega, publicidad, impuestos">
        <Input id="rf-extra" type="number" min={0} step="0.01" value={values.extra_costs} onChange={(event) => onChange('extra_costs', event.target.value)} />
      </Field>
      <Field label="Meta mínima (boletos)" htmlFor="rf-min" hint="Si no se alcanza, se posterga una vez y luego se cancela" required>
        <Input id="rf-min" type="number" min={1} step={1} value={values.min_tickets} onChange={(event) => onChange('min_tickets', event.target.value)} />
      </Field>
      {suggested > 0 && (
        <div className="space-y-2 rounded-xl bg-[color:var(--muted)] p-3 text-sm sm:col-span-3">
          <p className="flex flex-wrap items-center justify-between gap-2">
            <span>Con <strong>{suggested}</strong> boletos cubres los {formatPrice(costs)} de costos. Todo lo que vendas después es ganancia.</span>
            {goal !== suggested && <Button type="button" size="sm" variant="secondary" onClick={() => onChange('min_tickets', String(suggested))}>Usar como meta</Button>}
          </p>
          {goal > 0 && <p>Ganancia al llegar a la meta: <strong>{profit(goal)}</strong></p>}
          {goal > 0 && goal < suggested && <p className="font-medium text-[color:var(--danger)]">Con esta meta el sorteo se realizaría aunque pierdas dinero.</p>}
          {ticketsSold > 0 && <p>Con los {ticketsSold} boletos vendidos hasta ahora: <strong>{profit(ticketsSold)}</strong></p>}
          <p className="text-xs text-[color:var(--muted-foreground)]">No considera los códigos de descuento usados.</p>
        </div>
      )}
    </fieldset>
  );
}
