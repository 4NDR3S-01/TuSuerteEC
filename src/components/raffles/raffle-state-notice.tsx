import { CalendarClock, CirclePause, CircleX, SearchCheck } from 'lucide-react';
import { formatDateTime } from '../../lib/raffle/labels';
import { Notice } from '../ui/kit';

type Props = { raffle: { status: string; start_date: string | null; draw_date: string | null; cancel_reason: string | null; automation_paused_at: string | null } };

/** Explica por qué no se puede participar ahora y qué pasará después */
export function RaffleStateNotice({ raffle }: Props) {
  if (raffle.status === 'canceled') {
    return (
      <Notice tone="danger" icon={CircleX} title="Sorteo cancelado">
        {raffle.cancel_reason} Devolvemos el dinero de todos los boletos pagados: indica tu cuenta en «Mis boletos y pagos».
      </Notice>
    );
  }
  if (raffle.automation_paused_at) {
    return <Notice tone="warning" icon={CirclePause} title="Sorteo en pausa">Estamos revisando este sorteo antes de continuar. Tus boletos y pagos siguen registrados.</Notice>;
  }
  if (raffle.status === 'verifying') {
    return <Notice tone="warning" icon={SearchCheck} title="Verificando los últimos pagos">La participación terminó. Al completar la revisión publicaremos la lista de boletos y confirmaremos la hora del sorteo.</Notice>;
  }
  const upcoming = raffle.status === 'active' && raffle.start_date && new Date(raffle.start_date) > new Date();
  return (
    <Notice tone="warning" icon={CalendarClock}>
      {upcoming ? `La participación abre el ${formatDateTime(raffle.start_date)}.` : `La participación está cerrada. El sorteo será el ${formatDateTime(raffle.draw_date)}.`}
    </Notice>
  );
}
