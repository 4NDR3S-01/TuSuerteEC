'use server';

import type { CodeCheck } from '../../../../../components/payments/discount-field';
import { getCurrentUser } from '../../../../../lib/auth/get-user';
import { checkRateLimit } from '../../../../../lib/security/rate-limit';
import { PaymentRequestError, loadPurchasableRaffle, previewDiscount } from '../../../../../lib/payments/requests';
import { fromCents, toCents } from '../../../../../lib/payments/money';

/** Comprueba un código de descuento para esta compra (sin reservarlo) */
export async function previewRaffleDiscount(raffleId: string, tickets: number, code: string): Promise<CodeCheck> {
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
    return { success: true, promo: { id: result.codeId, code: result.code, discount_type: result.discount_type, value: result.value } };
  } catch (error) {
    return { success: false, error: error instanceof PaymentRequestError ? error.message : 'No pudimos validar el código.' };
  }
}
