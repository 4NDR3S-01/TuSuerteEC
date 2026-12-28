import { CalendarClock, CirclePause, CircleX, Hourglass, SearchCheck } from 'lucide-react';
import { formatDateTime } from '../../lib/raffle/labels';
import { publicState } from '../../lib/raffle/public-state';
import { Notice } from '../ui/kit';

type Props = {
  raffle: { status: string; start_date: string | null; end_date: string | null; draw_date: string | null; cancel_reason: string | null; automation_paused_at: string | null };
};

/** Explica por qué no se puede participar ahora y qué pasará después */
export function RaffleStateNotice({ raffle }: Props) {
  switch (publicState(raffle, new Date()).key) {
    case 'canceled':
      return (
        <Notice tone="danger" icon={CircleX} title="Sorteo cancelado">
          {raffle.cancel_reason} Devolvemos el dinero de todos los boletos pagados: indica tu cuenta en «Mis boletos y pagos».
        </Notice>
      );
    case 'paused':
      return <Notice tone="warning" icon={CirclePause} title="Sorteo en pausa">Estamos revisando este sorteo antes de continuar. Tus boletos y pagos siguen registrados.</Notice>;
    case 'verifying':
      return <Notice tone="warning" icon={SearchCheck} title="Verificando los últimos pagos">La participación terminó. Al completar la revisión publicaremos la lista de boletos y confirmaremos la hora del sorteo.</Notice>;
    case 'pending_result':
      return <Notice tone="warning" icon={Hourglass} title="Resultado pendiente">La fecha ya pasó y el resultado todavía no está publicado. Te avisaremos aquí mismo.</Notice>;
    case 'upcoming':
      return <Notice tone="warning" icon={CalendarClock}>La participación abre el {formatDateTime(raffle.start_date)}.</Notice>;
    case 'sale_closed':
    case 'closed':
      return <Notice tone="warning" icon={CalendarClock}>La participación está cerrada. El sorteo será el {formatDateTime(raffle.draw_date)}.</Notice>;
    default:
      return null;
  }
}
