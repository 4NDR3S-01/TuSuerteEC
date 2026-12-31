'use server';

import { revalidatePath } from 'next/cache';
import { AuthorizationError, requirePermission } from '../auth/get-user';
import { CorrectionError, correctPayment, type Correction } from '../payments/corrections';

/** Corrige un pago ya revisado. Solo administración. */
export async function correctPaymentAction(input: Correction): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
    const actor = await requirePermission('payments.correct');
    const { message } = await correctPayment(actor, input);
    for (const area of ['/administrador', '/staff', '/app']) revalidatePath(area, 'layout');
    return { success: true, message };
  } catch (error) {
    if (error instanceof CorrectionError || error instanceof AuthorizationError) return { success: false, error: error.message };
    console.error('[payment-corrections]', error);
    return { success: false, error: 'No se pudo corregir el pago. Intenta nuevamente.' };
  }
}
