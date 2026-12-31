import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase, uniqueReference } from './helpers';
import { buyTickets } from './purchases';
import { checkMoneyDaily, findMoneyProblems } from '../../src/lib/ops/money-check';
import { loadInbox } from '../../src/lib/ops/inbox';
import { approveManualPayment, rejectManualPayment } from '../../src/lib/payments/approve-manual-payment';

beforeEach(resetDatabase);

async function setup() {
  const [admin, buyer, method, raffle] = [await createUser('admin'), await createUser(), await createPaymentMethod(), await createRaffle({ ticket_price: 0.1 })];
  await prisma.discount_codes.create({ data: { code: 'DIEZ', discount_type: 'percent', value: 10, max_uses_per_user: 50 } });
  const pay = async (tickets: number, received?: number) => {
    actAs(buyer);
    const { transactionId } = await buyTickets(raffle.id, { paymentMethodId: method.id, reference: uniqueReference(), tickets, discountCode: 'DIEZ' });
    actAs(admin);
    if (received === 0) await rejectManualPayment({ transactionId: transactionId!, rejectionReason: 'No llegó', moneyReceived: false });
    else expect((await approveManualPayment({ transactionId: transactionId!, receivedCents: received, acceptPartial: true })).success).toBe(true);
    return transactionId!;
  };
  return { admin, buyer, raffle, pay };
}

describe('comprobación diaria del dinero', () => {
  it('con compras normales, de más, de menos y rechazadas, todo cuadra', async () => {
    const { pay } = await setup();
    await pay(3);
    await pay(7, 100);
    await pay(9, 50);
    await pay(2, 0);
    expect(await findMoneyProblems()).toEqual([]);
  });

  it('encuentra cada descuadre, avisa una vez y lo muestra en Hoy hasta que se arregla', async () => {
    const { admin, pay } = await setup();
    const [a, b] = [await pay(3), await pay(5)];
    await prisma.refunds.create({ data: { transaction_id: a, user_id: (await prisma.payment_transactions.findUniqueOrThrow({ where: { id: a } })).user_id, amount: 99, reason: 'x' } });
    await prisma.payment_transactions.update({ where: { id: b }, data: { status: 'rejected' } });
    const now = new Date();
    await checkMoneyDaily(now);
    await checkMoneyDaily(new Date(now.getTime() + 3_600_000));
    const problems = await findMoneyProblems();
    expect(problems.map((problem) => problem.paymentId).sort()).toEqual([a, b, b].sort());
    const notices = () => prisma.notifications.count({ where: { user_id: admin.id, title: 'Hay pagos que no cuadran' } });
    expect(await notices()).toBe(1);
    const inbox = async () => JSON.stringify(await loadInbox({ id: admin.id, role: 'admin' } as Parameters<typeof loadInbox>[0], now));
    expect(await inbox()).toContain('no cuadran');
    // Al día siguiente, sin nada nuevo, no se repite el aviso
    await checkMoneyDaily(new Date(now.getTime() + 25 * 3_600_000));
    expect(await notices()).toBe(1);
    await prisma.refunds.deleteMany();
    await prisma.payment_transactions.update({ where: { id: b }, data: { status: 'approved' } });
    await checkMoneyDaily(new Date(now.getTime() + 50 * 3_600_000));
    expect(await inbox()).not.toContain('no cuadran');
  });
});

it('la base no guarda fracciones de centavo', async () => {
  const { buyer, raffle } = await setup();
  const method = await prisma.payment_methods.findFirstOrThrow();
  const create = (amount: number) => prisma.payment_transactions.create({ data: { user_id: buyer.id, raffle_id: raffle.id, payment_method_id: method.id, transaction_type: 'raffle_ticket', amount } });
  await expect(create(1.005)).rejects.toThrow();
  await expect(prisma.$executeRaw`UPDATE raffles SET ticket_price = 0.1::float8 + 0.2::float8`).rejects.toThrow();
  // El ruido de los decimales se limpia antes de guardar
  expect((await create(0.1 + 0.2)).amount).toBe(0.3);
  for (const amount of [0.3, 3.3, 0.07, 1234.56, 99999.99]) await create(amount);
});
