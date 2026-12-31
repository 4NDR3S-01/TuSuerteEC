'use server';

import { getCurrentUser } from '../../../../../lib/auth/get-user';
import { checkRateLimit } from '../../../../../lib/security/rate-limit';
import { PaymentRequestError, loadPurchasableRaffle, previewDiscount } from '../../../../../lib/payments/requests';
import { fromCents, toCents } from '../../../../../lib/payments/money';

/** Calcula el total de una compra de boletos con un código de descuento (sin reservarlo) */
export async function previewRaffleDiscount(raffleId: string, tickets: number, code: string) {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Debes iniciar sesión para continuar' };
  if (!checkRateLimit(`discount-preview:${user.id}`, { limit: 20, windowMs: 10 * 60 * 1000 }).allowed) {
    return { success: false, error: 'Demasiados intentos. Espera unos minutos.' };
  }

  try {
    const raffle = await loadPurchasableRaffle(raffleId);
    const count = Number(tickets);
    if (!Number.isInteger(count) || count < 1) return { success: false, error: 'Cantidad de boletos no válida.' };
    const subtotal = fromCents(toCents(raffle.ticket_price) * count);
    const result = await previewDiscount(user, { code, scope: 'raffles', raffleId: raffle.id, subtotal });
    return { success: true, code: result.code, discount: result.discount, total: result.total, subtotal, label: result.label };
  } catch (error) {
    return { success: false, error: error instanceof PaymentRequestError ? error.message : 'No pudimos validar el código.' };
  }
}
