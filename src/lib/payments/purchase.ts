import type { Prisma } from '@prisma/client';
import { TOPUP } from '../balance/method';
import { prisma } from '../db';
import { forEachIsolated } from '../isolate';
import { releaseDiscounts } from '../marketing/discounts';
import { notify } from '../notify';
import type { PaymentMethod } from './types';

/** Una compra se registra antes de mostrar la cuenta de cobro: así ningún pago queda sin dueño */

const HOUR_MS = 3_600_000;
/** Tiempo para transferir y subir el comprobante */
const PURCHASE_MS = 24 * HOUR_MS;
/** Quien empezó justo antes del cierre alcanza a terminar */
export const MIN_PURCHASE_MS = HOUR_MS / 2;

export function purchaseDeadline(now: Date, saleEnd: Date | null): Date {
  const full = now.getTime() + PURCHASE_MS;
  return new Date(saleEnd ? Math.min(full, Math.max(saleEnd.getTime(), now.getTime() + MIN_PURCHASE_MS)) : full);
}

/** Compras que todavía esperan su comprobante */
export const awaitingProof = (now: Date) => ({ status: 'awaiting', expires_at: { gt: now } }) satisfies Prisma.payment_transactionsWhereInput;
/** Ocupan un lugar: en revisión o esperando el comprobante */
export const inProgress = (now: Date) => ({ OR: [{ status: 'pending' }, awaitingProof(now)] }) satisfies Prisma.payment_transactionsWhereInput;
/** Lo que nunca llegó a ser un pago no aparece en las listas */
export const ABANDONED = ['expired', 'canceled'];

/** Vencida o cancelada también se acepta: si la persona ya transfirió, su dinero no puede quedar sin registro */
export function acceptsProof(payment: { status: string; money_received: boolean | null }): boolean {
  return ['awaiting', ...ABANDONED].includes(payment.status) || (payment.status === 'rejected' && payment.money_received !== true);
}

/** Copia de los datos de cobro que vio la persona: no cambian aunque después se edite el método */
export type PaymentAccount = Pick<PaymentMethod, 'name' | 'type' | 'instructions' | 'config'>;
export const accountOf = ({ name, type, instructions, config }: PaymentMethod): PaymentAccount => ({ name, type, instructions, config });

export function requiresProof({ type, config }: Pick<PaymentMethod, 'type' | 'config'>): boolean {
  return (type === 'manual_transfer' ? config?.manual?.requiresProof : config?.qr?.requiresProof) ?? true;
}

/** Lo que ve quien compra */
export type Purchase = {
  id: string;
  status: string;
  amount: number;
  currency: string;
  /** «3 boletos de "Moto"», «el plan Oro» o «una recarga de saldo» */
  concept: string;
  tickets: number | null;
  account: PaymentAccount;
  expiresAt: string | null;
};

type PurchaseRow = {
  id: string; status: string; amount: number; currency: string; transaction_type: string; expires_at: Date | null; metadata: Prisma.JsonValue;
  payment_methods: { name: string; type: string; instructions: string | null; config: Prisma.JsonValue };
};
export const PURCHASE_SELECT = {
  id: true, status: true, amount: true, currency: true, transaction_type: true, expires_at: true, metadata: true, payment_methods: { select: { name: true, type: true, instructions: true, config: true } },
} satisfies Prisma.payment_transactionsSelect;

export function toPurchase(row: PurchaseRow): Purchase {
  const metadata = (row.metadata ?? {}) as { tickets_requested?: number; plan_name?: string; raffle?: { title?: string }; payment_account?: PaymentAccount };
  const topup = row.transaction_type === TOPUP;
  const tickets = metadata.plan_name || topup ? null : Number(metadata.tickets_requested) || 1;
  return {
    id: row.id, status: row.status, amount: row.amount, currency: row.currency, tickets, expiresAt: row.expires_at?.toISOString() ?? null,
    concept: topup ? 'una recarga de saldo' : tickets === null ? `el plan ${metadata.plan_name}` : `${tickets} ${tickets === 1 ? 'boleto' : 'boletos'} de "${metadata.raffle?.title ?? 'sorteo'}"`,
    // Los pagos anteriores no guardaban la cuenta
    account: metadata.payment_account ?? (row.payment_methods as unknown as PaymentAccount),
  };
}

/** Da por vencidas las compras sin comprobante y libera su código de descuento */
export async function expirePurchases(now: Date, userId?: string): Promise<void> {
  const due = await prisma.payment_transactions.findMany({
    where: { status: 'awaiting', expires_at: { lte: now }, ...(userId ? { user_id: userId } : {}) },
    select: { id: true, user_id: true, transaction_type: true, metadata: true },
  });
  await forEachIsolated(due, (purchase) =>
    prisma.$transaction(async (tx) => {
      const expired = await tx.payment_transactions.updateMany({ where: { id: purchase.id, status: 'awaiting', expires_at: { lte: now } }, data: { status: 'expired' } });
      if (expired.count === 0) return;
      await releaseDiscounts(tx, [purchase.id]);
      const { raffle, plan_name } = (purchase.metadata ?? {}) as { raffle?: { title?: string }; plan_name?: string };
      await notify(tx, {
        userId: purchase.user_id,
        title: 'Tu compra venció sin comprobante',
        message: `No recibimos el comprobante de tu ${purchase.transaction_type === TOPUP ? 'recarga de saldo' : `compra de ${raffle?.title ? `"${raffle.title}"` : `plan ${plan_name ?? ''}`.trim()}`}. Si ya transferiste, envíalo desde aquí y lo revisamos.`,
        type: 'warning',
        actionUrl: `/app/pagos/${purchase.id}`,
        email: null,
        dedupeKey: `purchase-expired:${purchase.id}`,
      });
    }),
  );
}
