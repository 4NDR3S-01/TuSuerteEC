'use server';

import { revalidatePath } from 'next/cache';
import { getAccountHolder, getCurrentUser, type User } from '../auth/get-user';
import type { Purchase } from '../payments/purchase';
import { PaymentRequestError, cancelPurchase, startPlanPurchase, startRafflePurchase, startTopup, submitProof, type PaymentProof, type PlanPurchaseInput, type RafflePurchaseInput } from '../payments/requests';
import { checkRateLimit } from '../security/rate-limit';

// Forma plana (sin unión discriminada) porque el proyecto compila con `strict: false`
export type PurchaseResult = { success: boolean; error?: string; purchase?: Purchase; /** Ya había una compra sin terminar */ existing?: boolean; late?: boolean; /** Pagada con saldo: ya se entregó */ paid?: { numbers: string[]; balanceCents: number } };

const SIGNED_OUT = 'Tu sesión se cerró. Vuelve a entrar para continuar.';

async function run<U extends User>(getUser: () => Promise<U | null>, limit: { key: string; max: number }, fallback: string, fn: (user: U) => Promise<Omit<PurchaseResult, 'success'> | void>): Promise<PurchaseResult> {
  const user = await getUser();
  if (!user) return { success: false, error: SIGNED_OUT };
  if (!checkRateLimit(`${limit.key}:${user.id}`, { limit: limit.max, windowMs: 60 * 60 * 1000 }).allowed) {
    return { success: false, error: 'Hiciste demasiados intentos. Espera unos minutos.' };
  }
  try {
    const result = await fn(user);
    revalidatePath('/app', 'layout');
    return { success: true, ...result };
  } catch (error) {
    if (!(error instanceof PaymentRequestError)) console.error('[purchases]', error);
    return { success: false, error: error instanceof PaymentRequestError ? error.message : fallback };
  }
}

/** Registra la compra de boletos y devuelve los datos para pagarla */
export async function startRafflePurchaseAction(raffleId: string, input: RafflePurchaseInput): Promise<PurchaseResult> {
  return run(getCurrentUser, { key: 'purchase-start', max: 30 }, 'No pudimos registrar tu compra. Intenta nuevamente.', (user) => startRafflePurchase(user, raffleId, input));
}

export async function startPlanPurchaseAction(planId: string, input: PlanPurchaseInput): Promise<PurchaseResult> {
  return run(getCurrentUser, { key: 'purchase-start', max: 30 }, 'No pudimos registrar tu compra. Intenta nuevamente.', (user) => startPlanPurchase(user, planId, input));
}

/** Empieza una recarga de saldo; se paga como cualquier compra */
export async function startTopupAction(input: { paymentMethodId: string; cents: number }): Promise<PurchaseResult> {
  return run(getCurrentUser, { key: 'purchase-start', max: 30 }, 'No pudimos registrar tu recarga. Intenta nuevamente.', (user) => startTopup(user, input));
}

/** Envía el comprobante de una compra, o corrige uno rechazado. También con la cuenta suspendida: el dinero ya salió. */
export async function submitProofAction(transactionId: string, input: PaymentProof): Promise<PurchaseResult> {
  return run(getAccountHolder, { key: 'purchase-proof', max: 15 }, 'No pudimos registrar tu comprobante. Tu compra sigue guardada: intenta nuevamente.', async (user) => {
    const result = await submitProof(user, transactionId, input);
    revalidatePath('/administrador', 'layout');
    revalidatePath('/staff', 'layout');
    return result;
  });
}

export async function cancelPurchaseAction(transactionId: string): Promise<PurchaseResult> {
  return run(getCurrentUser, { key: 'purchase-cancel', max: 30 }, 'No pudimos cambiar tu compra. Intenta nuevamente.', (user) => cancelPurchase(user, transactionId));
}
