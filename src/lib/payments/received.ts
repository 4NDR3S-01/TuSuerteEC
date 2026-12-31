import { toCents } from './money';

/** Reglas del monto recibido. Sin acceso a la base: la pantalla muestra lo mismo que hará el servidor. */

export const MAX_RECEIVED_CENTS = 100_000_00;

/** Lo que llegó al banco. Los pagos anteriores al registro valen su total. */
export const receivedOf = (payment: { received_cents: number | null; amount: number }): number => payment.received_cents ?? toCents(payment.amount);

export type Settlement = {
  /** Alcanza para todo lo comprado */
  full: boolean;
  /** Boletos que cubre lo recibido; `null` en planes, que no se dan en partes */
  tickets: number | null;
  /** Lo que sobra y se devuelve al aprobar */
  excess: number;
};

/** Qué cubre lo recibido, al precio que pagó la persona (con su descuento repartido entre sus boletos) */
export function settle(received: number, due: number, tickets: number | null): Settlement {
  if (received >= due) return { full: true, tickets, excess: received - due };
  if (tickets === null) return { full: false, tickets: null, excess: received };
  const covered = Math.floor((received * tickets) / due);
  return { full: false, tickets: covered, excess: Math.max(0, received - Math.round((covered * due) / tickets)) };
}
