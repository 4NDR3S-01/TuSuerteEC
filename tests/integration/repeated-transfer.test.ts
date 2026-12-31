import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase } from './helpers';
import { createManualTransferPayment } from '../../src/app/(app)/app/sorteos/[id]/actions';
import { approveManualPayment, rejectManualPayment } from '../../src/lib/payments/approve-manual-payment';
import { loadPayments } from '../../src/lib/queries/operations';

beforeEach(resetDatabase);

async function setup() {
  const [staff, buyer, method, raffle] = [await createUser('staff'), await createUser(), await createPaymentMethod(), await createRaffle()];
  const buy = (reference: string, options: { methodId?: string; receiptUrl?: string } = {}) => {
    actAs(buyer);
    return createManualTransferPayment(raffle.id, { paymentMethodId: options.methodId ?? method.id, reference, receiptUrl: options.receiptUrl, tickets: 1 });
  };
  const receipt = async (sha256: string) => {
    const name = `${randomUUID()}.png`;
    await prisma.uploads.create({ data: { owner_id: buyer.id, folder: 'payment-receipts', file_name: name, mime_type: 'image/png', size: 10, sha256 } });
    return `/api/files/payment-receipts/${name}`;
  };
  const approve = (id: string | undefined, adminComment?: string) => {
    actAs(staff);
    return approveManualPayment({ transactionId: id!, adminComment });
  };
  const reject = (id: string | undefined, moneyReceived: boolean, adminComment?: string) => {
    actAs(staff);
    return rejectManualPayment({ transactionId: id!, rejectionReason: 'No corresponde', moneyReceived, adminComment });
  };
  return { staff, buyer, buy, receipt, approve, reject };
}

describe('una transferencia paga una sola vez', () => {
  it('no acepta la referencia de un pago que se devuelve, aunque cambien guiones, espacios o mayúsculas', async () => {
    const { buy, reject } = await setup();
    const first = await buy('Trx-00 123');
    expect((await reject(first.transactionId, true)).success).toBe(true);
    for (const reference of ['Trx-00 123', 'TRX00123', 'trx.00/123', '#trx_00-123']) expect((await buy(reference)).error).toMatch(/ya fue registrado/);
    expect((await buy('TRX-00124')).success).toBe(true);
  });

  it('si el dinero no había llegado, se puede volver a enviar la misma referencia', async () => {
    const { buy, approve, reject } = await setup();
    const first = await buy('TRX-1');
    await reject(first.transactionId, false);
    const again = await buy('trx1');
    expect(again.success).toBe(true);
    expect((await approve(again.transactionId)).success).toBe(true);
  });

  it('dos escrituras de la misma referencia a la vez: solo entra una', async () => {
    const { buy } = await setup();
    const results = await Promise.all(['AB-1234', 'ab1234', 'AB 1234'].map((reference) => buy(reference)));
    expect(results.filter((result) => result.success)).toHaveLength(1);
  });

  it('una referencia de puros signos no sirve', async () => {
    const { buy } = await setup();
    expect((await buy('-----')).error).toMatch(/letras o números/);
  });

  it('con otro método avisa a quien revisa y exige explicarlo; queda en el registro', async () => {
    const { buy, approve } = await setup();
    const other = await createPaymentMethod();
    const first = await buy('TRX-9');
    expect((await approve(first.transactionId)).success).toBe(true);
    const second = await buy('TRX9', { methodId: other.id });
    const { rows } = await loadPayments({ status: 'pending', page: 1 });
    expect(rows[0]).toMatchObject({ id: second.transactionId, duplicate: true, matches: [{ id: first.transactionId, same_reference: true, same_method: false }] });

    expect((await approve(second.transactionId)).error).toMatch(/misma referencia/);
    expect(await prisma.raffle_entries.count()).toBe(1);
    expect((await approve(second.transactionId, 'Son dos bancos distintos, vi ambos ingresos')).success).toBe(true);
    const log = await prisma.audit_logs.findFirstOrThrow({ where: { action: 'payment.approve', entity_id: second.transactionId } });
    expect(log.data).toMatchObject({ repeated_with: [first.transactionId] });
  });

  it('el mismo archivo con otra referencia también avisa; no crea una segunda devolución sin explicarlo', async () => {
    const { buy, receipt, approve, reject } = await setup();
    const first = await buy('UNO-1', { receiptUrl: await receipt('misma-huella') });
    await approve(first.transactionId);
    const second = await buy('DOS-2', { receiptUrl: await receipt('misma-huella') });
    expect((await reject(second.transactionId, true)).error).toMatch(/mismo archivo/);
    expect(await prisma.refunds.count()).toBe(0);
    expect((await reject(second.transactionId, false)).success).toBe(true);

    const third = await buy('TRES-3', { receiptUrl: await receipt('otra-huella') });
    expect((await approve(third.transactionId)).success).toBe(true);
  });
});
