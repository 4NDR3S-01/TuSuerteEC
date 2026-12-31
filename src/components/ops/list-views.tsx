import { PaymentReview } from '../admin/payment-review';
import { RefundsManagement } from '../admin/refunds-management';
import { WinnersTable } from '../admin/winners-table';
import { can } from '../../lib/auth/roles';
import { REFUND_STATES, WINNER_FILTERS, loadPayments, loadRefundsPage, loadWinnersPage, type PaymentStatusFilter, type WinnerFilter } from '../../lib/queries/operations';
import { isUuid, oneOf, pageParam } from '../../lib/queries/page';
import { encryptionReady } from '../../lib/refunds/crypto';

/** Las mismas listas en su sección y en la ficha de cada sorteo. La página comprueba el permiso antes de mostrarlas. */

type Query = Record<string, string | undefined>;
type ViewProps = {
  query: Query;
  user: { id: string; role: string };
  /** Dentro de la ficha: solo lo de este sorteo */
  raffleId?: string;
};

const PAYMENT_STATES: PaymentStatusFilter[] = ['pending', 'approved', 'rejected', 'all'];

/** Un `sorteo` en la dirección también filtra las listas generales */
function scopeOf({ query, raffleId }: ViewProps) {
  return raffleId ?? (isUuid(query.sorteo) ? query.sorteo : undefined);
}

export async function PaymentsView(props: ViewProps) {
  const { query, user, raffleId } = props;
  const status = oneOf(query.estado, PAYMENT_STATES);
  const data = await loadPayments({ raffleId: scopeOf(props), status, q: query.q, page: pageParam(query.pagina), selected: query.pago });
  const params = { ver: query.ver, sorteo: raffleId ? undefined : scopeOf(props), estado: status, q: query.q };
  return <PaymentReview data={data} currentUserId={user.id} canCorrect={can(user.role, 'payments.correct')} status={status} params={params} requested={Boolean(query.pago)} now={new Date().toISOString()} />;
}

export async function WinnersView(props: ViewProps) {
  const { query, user, raffleId } = props;
  const state = oneOf(query.estado, Object.keys(WINNER_FILTERS) as WinnerFilter[]);
  const data = await loadWinnersPage({ raffleId: scopeOf(props), state, q: query.q, page: pageParam(query.pagina), selected: query.ganador });
  return (
    <WinnersTable
      data={data}
      currentUserId={user.id}
      state={state}
      params={{ ver: query.ver, sorteo: raffleId ? undefined : scopeOf(props), q: query.q }}
      exportRaffleId={scopeOf(props)}
      canDisqualify={can(user.role, 'raffles.manage')}
      single={isUuid(query.ganador)}
      inRaffle={Boolean(raffleId)}
    />
  );
}

export async function RefundsView(props: ViewProps) {
  const { query, raffleId } = props;
  const state = oneOf(query.estado, REFUND_STATES);
  const data = await loadRefundsPage({ raffleId: scopeOf(props), state, page: pageParam(query.pagina), selected: query.devolucion });
  return <RefundsManagement data={data} state={state} params={{ ver: query.ver, sorteo: raffleId ? undefined : scopeOf(props) }} encryptionReady={encryptionReady()} single={isUuid(query.devolucion)} />;
}
