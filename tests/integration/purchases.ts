import { cancelPurchaseAction, startPlanPurchaseAction, startRafflePurchaseAction, submitProofAction, type PurchaseResult } from '../../src/lib/actions/purchases';

type Proof = { paymentMethodId: string; reference: string; receiptUrl?: string; notes?: string; discountCode?: string; amount?: number };

/** Una compra completa: la registra y envía el comprobante. Si este falla, la descarta. */
async function complete(started: PurchaseResult, { reference, receiptUrl, notes }: Proof) {
  if (!started.success) return { ...started, transactionId: undefined, amount: undefined, tickets: undefined };
  const { id, amount, tickets } = started.purchase!;
  const sent = await submitProofAction(id, { reference, receiptUrl, notes });
  if (!sent.success) await cancelPurchaseAction(id);
  return { ...sent, transactionId: sent.success ? id : undefined, amount, tickets };
}

export async function buyTickets(raffleId: string, { tickets, ...proof }: Proof & { tickets: number }) {
  return complete(await startRafflePurchaseAction(raffleId, { ...proof, tickets }), proof);
}

export async function buyPlan(planId: string, proof: Proof) {
  return complete(await startPlanPurchaseAction(planId, proof), proof);
}
