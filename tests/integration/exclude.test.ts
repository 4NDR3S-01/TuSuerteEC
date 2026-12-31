import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase, uniqueReference } from './helpers';
import { createManualTransferPayment } from '../../src/app/(app)/app/sorteos/[id]/actions';
import { excludeFromRaffle } from '../../src/lib/actions/admin';
import { SYSTEM_ACTOR } from '../../src/lib/audit';
import { approveManualPayment } from '../../src/lib/payments/approve-manual-payment';
import { cancelRaffle } from '../../src/lib/raffle/cancel';
import { advanceRaffle } from '../../src/lib/raffle/lifecycle';
import { raffleSales } from '../../src/lib/raffle/sales';
import { closeRaffle } from '../../src/lib/raffle/raffle-algorithm';

beforeEach(resetDatabase);

const REASON = 'Usó el comprobante de otra persona';

async function setup() {
  const [admin, staff, cheat, buyer, method] = [await createUser('admin'), await createUser('staff'), await createUser(), await createUser(), await createPaymentMethod()];
  const raffle = await createRaffle({ entry_mode: 'tickets_only', ticket_price: 5, min_tickets: 3 });
  const request = async (user: typeof buyer, tickets: number) => {
    actAs(user);
    return createManualTransferPayment(raffle.id, { paymentMethodId: method.id, reference: uniqueReference(), tickets });
  };
  const approve = (transactionId: string) => {
    actAs(staff);
    return approveManualPayment({ transactionId });
  };
  const buy = async (user: typeof buyer, tickets: number) => {
    const { transactionId } = await request(user, tickets);
    expect((await approve(transactionId!)).success).toBe(true);
    return transactionId!;
  };
  return { admin, staff, cheat, buyer, raffle, request, approve, buy };
}

describe('excluir de un sorteo', () => {
  it('sus boletos no cuentan para la meta ni entran al sorteo, y se devuelve lo pagado si corresponde', async () => {
    const { admin, cheat, buyer, raffle, buy } = await setup();
    const paid = await buy(cheat, 2);
    await buy(buyer, 1);
    actAs(admin);
    expect((await excludeFromRaffle(cheat.id, raffle.id, REASON, true)).error).toBeNull();
    expect((await raffleSales(prisma, [raffle.id])).get(raffle.id)!.tickets).toBe(1);
    expect(await prisma.refunds.findMany({ select: { transaction_id: true, amount: true } })).toEqual([{ transaction_id: paid, amount: 10 }]);
    expect((await prisma.notifications.findFirstOrThrow({ where: { user_id: cheat.id, title: 'Te excluimos de un sorteo' } })).message).toContain(REASON);
    expect((await excludeFromRaffle(cheat.id, raffle.id, REASON, true)).error).toMatch(/no tiene boletos/);

    // Sin sus boletos no se llega a la meta: se posterga
    await prisma.raffles.update({ where: { id: raffle.id }, data: { status: 'verifying', end_date: new Date() } });
    expect(await advanceRaffle(raffle.id, new Date())).toBe('postponed');
    await prisma.$transaction((tx) => closeRaffle(tx, raffle.id, SYSTEM_ACTOR, new Date()));
    const eligible = await prisma.raffle_entries.findMany({ where: { raffle_id: raffle.id, eligible: true } });
    expect(eligible.map((entry) => entry.user_id)).toEqual([buyer.id]);
  });

  it('no puede volver a comprar ni recibir los boletos de un pago pendiente', async () => {
    const { admin, cheat, raffle, request, approve, buy } = await setup();
    await buy(cheat, 1);
    const pending = await request(cheat, 1);
    actAs(admin);
    await excludeFromRaffle(cheat.id, raffle.id, REASON, false);
    expect((await approve(pending.transactionId!)).error).toMatch(/excluida/);
    expect((await prisma.payment_transactions.findUniqueOrThrow({ where: { id: pending.transactionId! } })).status).toBe('pending');
    expect((await request(cheat, 1)).error).toMatch(/excluida/);
  });

  it('si después se cancela el sorteo, no se devuelve a quien se excluyó sin devolución', async () => {
    const { admin, cheat, buyer, raffle, buy } = await setup();
    await buy(cheat, 1);
    const honest = await buy(buyer, 1);
    actAs(admin);
    await excludeFromRaffle(cheat.id, raffle.id, REASON, false);
    await prisma.$transaction((tx) => cancelRaffle(tx, { raffleId: raffle.id, reason: 'Prueba', actor: SYSTEM_ACTOR, now: new Date() }));
    expect((await prisma.refunds.findMany()).map((refund) => refund.transaction_id)).toEqual([honest]);
  });

  it('solo la administración, con motivo y decisión sobre el dinero, antes del cierre y sin participar', async () => {
    const { admin, staff, cheat, raffle, buy } = await setup();
    await buy(cheat, 1);
    actAs(staff);
    expect((await excludeFromRaffle(cheat.id, raffle.id, REASON, false)).error).toBeTruthy();
    actAs(admin);
    expect((await excludeFromRaffle(cheat.id, raffle.id, 'corto', false)).error).toMatch(/motivo/);
    expect((await excludeFromRaffle(cheat.id, raffle.id, REASON, undefined as never)).error).toMatch(/dinero/);
    await prisma.raffle_entries.create({ data: { raffle_id: raffle.id, user_id: admin.id, ticket_number: '000900' } });
    expect((await excludeFromRaffle(cheat.id, raffle.id, REASON, false)).error).toMatch(/participas/);
    await prisma.raffle_entries.deleteMany({ where: { user_id: admin.id } });
    await prisma.raffles.update({ where: { id: raffle.id }, data: { status: 'closed' } });
    expect((await excludeFromRaffle(cheat.id, raffle.id, REASON, false)).error).toMatch(/cerró/);
  });

  it('excluir mientras se cierra: gana uno de los dos, nunca a medias', async () => {
    const { admin, cheat, buyer } = await setup();
    actAs(admin);
    for (let i = 0; i < 8; i += 1) {
      const raffle = await createRaffle({ entry_mode: 'tickets_only' });
      await prisma.raffle_entries.createMany({ data: [cheat, buyer].map((user, index) => ({ raffle_id: raffle.id, user_id: user.id, ticket_number: `00000${index + 1}` })) });
      const [excluded] = await Promise.all([
        excludeFromRaffle(cheat.id, raffle.id, REASON, false),
        prisma.$transaction((tx) => closeRaffle(tx, raffle.id, SYSTEM_ACTOR, new Date())),
      ]);
      const entry = await prisma.raffle_entries.findFirstOrThrow({ where: { raffle_id: raffle.id, user_id: cheat.id } });
      expect(entry.eligible).toBe(excluded.error !== null);
      expect(entry.excluded_at === null).toBe(excluded.error !== null);
    }
  });
});
