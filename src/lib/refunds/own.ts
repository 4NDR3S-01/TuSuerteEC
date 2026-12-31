import 'server-only';

import type { refunds } from '@prisma/client';
import { decryptText } from './crypto';

/** Número completo para su dueño; si falta la clave en el servidor, solo los últimos dígitos */
function ownAccountNumber(refund: { account_number_enc: string | null; account_last4: string | null }) {
  if (!refund.account_number_enc) return null;
  try {
    return decryptText(refund.account_number_enc);
  } catch (error) {
    console.error('[refunds] no se pudo descifrar la cuenta', error);
    return `•••• ${refund.account_last4}`;
  }
}

/** Lo que ve de su devolución la persona que la recibe */
export function ownRefund(refund: refunds) {
  return {
    id: refund.id,
    /** Retiro de saldo, no la devolución de un pago */
    withdrawal: refund.transaction_id === null,
    destination: refund.destination,
    amount: refund.amount,
    currency: refund.currency,
    reason: refund.reason,
    status: refund.status,
    bankName: refund.bank_name,
    accountType: refund.account_type,
    accountNumber: ownAccountNumber(refund),
    reference: refund.transfer_reference,
    receiptUrl: refund.receipt_url,
    dismissReason: refund.dismiss_reason,
    paidAt: refund.paid_at?.toISOString() ?? null,
  };
}
