import { fromLocalInput } from '../../../lib/datetime-input';
import type { RaffleFormState } from '../../../lib/raffle/form';
import { formatDateTime } from '../../../lib/raffle/labels';
import { RaffleCard } from '../../raffles/raffle-card';
import { RaffleFacts } from '../../raffles/raffle-facts';

const number = (value: string) => (Number(value) > 0 ? Number(value) : null);

/** Lo que verá el público, con los componentes de la página pública */
export function RafflePreview({ form, facts = false }: { form: RaffleFormState; facts?: boolean }) {
  const free = form.entry_mode === 'subscribers_only';
  const raffle = {
    id: 'vista-previa', title: form.title.trim() || 'Título del sorteo', prize_description: form.prize_description.trim() || 'Qué recibe el ganador', prize_category: form.prize_category, image_url: form.photos[0]?.url ?? null,
    status: 'active', entry_mode: form.entry_mode, ticket_price: free ? null : number(form.ticket_price), total_winners: number(form.total_winners) ?? 1, max_entries_per_user: number(form.max_entries_per_user),
    start_date: fromLocalInput(form.start_date), end_date: fromLocalInput(form.end_date), draw_date: fromLocalInput(form.draw_date), is_trending: form.is_trending, goal_percent: free || !number(form.min_tickets) ? null : 0,
  };
  return (
    <section aria-label="Vista previa de la página pública" className="space-y-4">
      <p className="text-sm font-bold">Así lo verá el público</p>
      {/* Los enlaces de la muestra no llevan a ninguna parte */}
      <div inert className="space-y-4">
        <RaffleCard raffle={raffle} href="#" />
        {facts && <RaffleFacts raffle={raffle} />}
      </div>
    </section>
  );
}

type Deadlines = { reviewHours: number; postponeDays: number; claimDays: number };

/** Qué ocurrirá y cuándo con las fechas escritas */
export function RaffleTimeline({ form, deadlines }: { form: RaffleFormState; deadlines: Deadlines }) {
  const [start, end, draw] = [form.start_date, form.end_date, form.draw_date].map(fromLocalInput);
  if (!end || !draw) return null;
  const plus = (iso: string, ms: number) => new Date(new Date(iso).getTime() + ms).toISOString();
  const steps: Array<[string, string]> = [
    [start ? formatDateTime(start) : 'Al publicar', 'Se abre la participación.'],
    [formatDateTime(end), 'El sistema cierra la venta.'],
    [`Hasta el ${formatDateTime(plus(end, deadlines.reviewHours * 3_600_000))}`, 'El equipo revisa los últimos pagos.'],
    ...(form.entry_mode === 'subscribers_only' ? [] : [['Después de la revisión', `Si no se llegó a la meta, se posterga una vez ${deadlines.postponeDays} días; si tampoco se llega, se cancela y se devuelve el dinero.`] as [string, string]]),
    [formatDateTime(draw), 'El sistema sortea y avisa a los ganadores.'],
    [`Hasta el ${formatDateTime(plus(draw, deadlines.claimDays * 86_400_000))}`, 'Cada ganador acepta su premio; si no, pasa a un suplente.'],
  ];
  return (
    <section>
      <h3 className="text-sm font-bold">Qué hará el sistema con estas fechas</h3>
      <ol className="mt-3 border-l-2 border-[color:var(--border-strong)] pl-5 text-sm">
        {steps.map(([when, what]) => (
          <li key={what} className="pb-4 last:pb-0">
            <p className="font-semibold">{when}</p>
            <p className="text-[color:var(--muted-foreground)]">{what}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
