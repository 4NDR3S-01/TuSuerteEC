import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase, uniqueReference } from './helpers';
import { createManualTransferPayment } from '../../src/app/(app)/app/sorteos/[id]/actions';
import { deleteRaffle, setRaffleStatus } from '../../src/lib/actions/admin';

beforeEach(resetDatabase);

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('volver a borrador mientras alguien compra', () => {
  it('o se registra la compra o el sorteo vuelve a borrador, nunca ambas (60 intentos)', async () => {
    const [admin, method] = [await createUser('admin'), await createPaymentMethod()];
    for (let i = 0; i < 60; i += 1) {
      const [buyer, raffle] = [await createUser(), await createRaffle({ min_tickets: 5 })];
      actAs(buyer);
      const purchase = createManualTransferPayment(raffle.id, { paymentMethodId: method.id, reference: uniqueReference(), tickets: 1 });
      await wait(i % 20);
      actAs(admin);
      const [payment, change] = await Promise.all([purchase, setRaffleStatus(raffle.id, 'draft')]);
      expect([payment.success, change.error === null], `intento ${i}`).not.toEqual([true, true]);
      const { status } = await prisma.raffles.findUniqueOrThrow({ where: { id: raffle.id } });
      expect(status === 'draft' && (await prisma.payment_transactions.count({ where: { raffle_id: raffle.id } })) > 0).toBe(false);
    }
  });

  it('la compra usa el precio vigente al tomar el bloqueo, no el leído antes', async () => {
    const [buyer, method, raffle] = [await createUser(), await createPaymentMethod(), await createRaffle({ ticket_price: 2 })];
    let locked!: () => void;
    const ready = new Promise<void>((resolve) => { locked = resolve; });
    const edit = prisma.$transaction(async (tx) => {
      await tx.raffles.update({ where: { id: raffle.id }, data: { ticket_price: 7 } });
      locked();
      await wait(200);
    });
    await ready;
    actAs(buyer);
    const [result] = await Promise.all([createManualTransferPayment(raffle.id, { paymentMethodId: method.id, reference: uniqueReference(), tickets: 1 }), edit]);
    expect(result).toMatchObject({ success: true, amount: 7 });
  });

  it('un borrador con pagos rechazados se conserva: es el registro de ese dinero', async () => {
    const [admin, buyer, method, raffle] = [await createUser('admin'), await createUser(), await createPaymentMethod(), await createRaffle({ status: 'draft' })];
    await prisma.payment_transactions.create({ data: { user_id: buyer.id, raffle_id: raffle.id, payment_method_id: method.id, transaction_type: 'raffle_ticket', amount: 2, status: 'rejected' } });
    actAs(admin);
    expect((await deleteRaffle(raffle.id)).error).toMatch(/pagos/);
    const empty = await createRaffle({ status: 'draft' });
    expect((await deleteRaffle(empty.id)).error).toBeNull();
  });
});
