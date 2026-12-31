import { cn } from '../../lib/utils';

export type TicketNumber = { number: string; winner?: boolean; byPlan?: boolean };

/** Números como boletos dibujados. Sin los ceros de relleno, que nadie dicta por teléfono. */
export function TicketNumbers({ tickets, label = 'Números de boleto', className }: { tickets: TicketNumber[]; label?: string; className?: string }) {
  return (
    <ul className={cn('flex flex-wrap gap-2', className)} aria-label={label}>
      {tickets.map((ticket) => (
        <li key={ticket.number} className="text-center">
          <span className="panel-ticket" data-winner={ticket.winner ? '' : undefined}>{shortNumber(ticket.number)}</span>
          {(ticket.winner || ticket.byPlan) && <span className="mt-0.5 block text-xs font-semibold">{ticket.winner ? 'Ganador' : 'Por tu plan'}</span>}
        </li>
      ))}
    </ul>
  );
}

/** «000147» → «0147»: al menos cuatro cifras */
export const shortNumber = (number: string): string => number.replace(/^0+(?=\d{4})/, '');
