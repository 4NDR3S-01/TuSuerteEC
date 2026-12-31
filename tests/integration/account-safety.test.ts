import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase, uniqueReference } from './helpers';
import { createManualTransferPayment } from '../../src/app/(app)/app/sorteos/[id]/actions';
import { deletePlan, deleteUser, suspendUser, updateUserRole } from '../../src/lib/actions/admin';
import { createPlanManualPayment } from '../../src/lib/actions/subscriptions';
import { approveManualPayment } from '../../src/lib/payments/approve-manual-payment';

beforeEach(resetDatabase);

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('eliminar una cuenta mientras envía un pago', () => {
  it('nunca se confirma un pago que después desaparece (60 intentos)', async () => {
    const [admin, method, raffle] = [await createUser('admin'), await createPaymentMethod(), await createRaffle()];
    for (let i = 0; i < 60; i += 1) {
      const buyer = await createUser();
      actAs(buyer);
      const purchase = createManualTransferPayment(raffle.id, { paymentMethodId: method.id, reference: uniqueReference(), tickets: 1 });
      await wait(i % 20);
      actAs(admin);
      const [payment, deletion] = await Promise.all([purchase, deleteUser(buyer.id)]);
      expect([payment.success, deletion.success], `intento ${i}`).not.toEqual([true, true]);
      expect(await prisma.payment_transactions.count({ where: { user_id: buyer.id } })).toBe(payment.success ? 1 : 0);
      expect(await prisma.users.count({ where: { id: buyer.id } })).toBe(deletion.success ? 0 : 1);
    }
  });

  it('lo mismo con el pago de un plan (30 intentos)', async () => {
    const [admin, method] = [await createUser('admin'), await createPaymentMethod()];
    const plan = await prisma.plans.create({ data: { name: 'Básico', price: 5 } });
    for (let i = 0; i < 30; i += 1) {
      const buyer = await createUser();
      actAs(buyer);
      const purchase = createPlanManualPayment(plan.id, { paymentMethodId: method.id, reference: uniqueReference() });
      await wait(i % 15);
      actAs(admin);
      const [payment, deletion] = await Promise.all([purchase, deleteUser(buyer.id)]);
      expect([payment.success, deletion.success], `intento ${i}`).not.toEqual([true, true]);
      expect(await prisma.payment_transactions.count({ where: { user_id: buyer.id } })).toBe(payment.success ? 1 : 0);
    }
  });

  it('espera a la compra que está a medio guardar y entonces la ve', async () => {
    const [admin, buyer, method, raffle] = [await createUser('admin'), await createUser(), await createPaymentMethod(), await createRaffle()];
    let saved!: () => void;
    const inserted = new Promise<void>((resolve) => { saved = resolve; });
    let finish!: () => void;
    const held = new Promise<void>((resolve) => { finish = resolve; });
    const purchase = prisma.$transaction(async (tx) => {
      await tx.payment_transactions.create({ data: { user_id: buyer.id, raffle_id: raffle.id, payment_method_id: method.id, transaction_type: 'raffle_ticket', amount: 2 } });
      saved();
      await held;
    });
    await inserted;
    actAs(admin);
    const deletion = deleteUser(buyer.id);
    await wait(150);
    finish();
    await purchase;
    expect((await deletion).error).toMatch(/pagos/);
    expect(await prisma.payment_transactions.count()).toBe(1);
  });
});

describe('registros de dinero y de sorteos', () => {
  it('la base no deja borrar una persona, un sorteo o un pago con registros', async () => {
    const [buyer, staff, method, raffle] = [await createUser(), await createUser('staff'), await createPaymentMethod(), await createRaffle()];
    const payment = await prisma.payment_transactions.create({
      data: { user_id: buyer.id, raffle_id: raffle.id, payment_method_id: method.id, transaction_type: 'raffle_ticket', amount: 2, status: 'approved', reviewed_by: staff.id },
    });
    const entry = await prisma.raffle_entries.create({ data: { raffle_id: raffle.id, user_id: buyer.id, ticket_number: '000001', payment_transaction_id: payment.id } });
    await prisma.winners.create({ data: { raffle_id: raffle.id, user_id: buyer.id, entry_id: entry.id } });
    await expect(prisma.users.delete({ where: { id: buyer.id } })).rejects.toThrow();
    await expect(prisma.users.delete({ where: { id: staff.id } })).rejects.toThrow();
    await expect(prisma.raffles.delete({ where: { id: raffle.id } })).rejects.toThrow();
    await expect(prisma.payment_transactions.delete({ where: { id: payment.id } })).rejects.toThrow();
    await expect(prisma.raffle_entries.delete({ where: { id: entry.id } })).rejects.toThrow();
    expect(await prisma.payment_transactions.findFirstOrThrow()).toMatchObject({ user_id: buyer.id, raffle_id: raffle.id, reviewed_by: staff.id });
  });

  it('ninguna clave de esas tablas borra ni vacía en cascada', async () => {
    const rows = await prisma.$queryRaw<Array<{ name: string }>>`
      SELECT conname AS name FROM pg_constraint
      WHERE contype = 'f' AND connamespace = current_schema()::regnamespace AND confdeltype <> 'r'
        AND conrelid::regclass::text IN ('payment_transactions', 'refunds', 'raffle_entries', 'winners', 'subscriptions', 'discount_redemptions', 'raffle_draw_secrets')`;
    expect(rows).toEqual([]);
  });

  it('no elimina a quien revisó un pago y lo explica; se conserva quién lo revisó', async () => {
    const [admin, staff, buyer, method, raffle] = [await createUser('admin'), await createUser('staff'), await createUser(), await createPaymentMethod(), await createRaffle()];
    actAs(buyer);
    const { transactionId } = await createManualTransferPayment(raffle.id, { paymentMethodId: method.id, reference: uniqueReference(), tickets: 1 });
    actAs(staff);
    expect((await approveManualPayment({ transactionId: transactionId as string })).success).toBe(true);
    actAs(admin);
    expect((await deleteUser(staff.id)).error).toMatch(/revisó pagos/);
    expect((await prisma.payment_transactions.findFirstOrThrow()).reviewed_by).toBe(staff.id);
  });

  it('no elimina a quien tiene un plan, aunque no tenga pagos', async () => {
    const [admin, user] = [await createUser('admin'), await createUser()];
    await prisma.subscriptions.create({ data: { user_id: user.id, status: 'expired' } });
    actAs(admin);
    expect((await deleteUser(user.id)).error).toMatch(/planes/);
  });

  it('eliminar un plan mientras alguien lo paga no deja un pago sin plan (20 intentos)', async () => {
    const [admin, method] = [await createUser('admin'), await createPaymentMethod()];
    for (let i = 0; i < 20; i += 1) {
      const [buyer, plan] = [await createUser(), await prisma.plans.create({ data: { name: 'Básico', price: 5 } })];
      actAs(buyer);
      const purchase = createPlanManualPayment(plan.id, { paymentMethodId: method.id, reference: uniqueReference() });
      await wait(i % 15);
      actAs(admin);
      const [payment, deletion] = await Promise.all([purchase, deletePlan(plan.id)]);
      expect([payment.success, deletion.error === null], `intento ${i}`).not.toEqual([true, true]);
    }
  });
});

describe('siempre queda un administrador', () => {
  const activeAdmins = () => prisma.profiles.count({ where: { role: 'admin', user: { suspended_at: null } } });
  const actions = {
    'quitar el rol': (id: string) => updateUserRole(id, 'staff'),
    suspender: (id: string) => suspendUser(id, 'review', 'Prueba de carrera'),
    eliminar: (id: string) => deleteUser(id),
  };
  const names = Object.keys(actions) as Array<keyof typeof actions>;

  for (const [first, second] of names.flatMap((one, index) => names.slice(index).map((two) => [one, two] as const))) {
    it(`dos administradores a la vez: ${first} y ${second} (15 intentos)`, async () => {
      for (let i = 0; i < 15; i += 1) {
        await resetDatabase();
        const [ana, beto] = [await createUser('admin'), await createUser('admin')];
        actAs(ana);
        const one = actions[first](beto.id);
        actAs(beto);
        const two = actions[second](ana.id);
        const results = await Promise.all([one, two]);
        expect(await activeAdmins(), `intento ${i}`).toBe(1);
        expect(results.filter((result) => result.success)).toHaveLength(1);
      }
    });
  }

  it('quien acaba de perder el rol ya no puede cambiar a otros, aunque su acción estuviera en camino', async () => {
    for (let i = 0; i < 15; i += 1) {
      await resetDatabase();
      const [ana, beto] = [await createUser('admin'), await createUser('admin')];
      await createUser('admin');
      actAs(ana);
      const one = updateUserRole(beto.id, 'staff');
      actAs(beto);
      const two = updateUserRole(ana.id, 'staff');
      expect((await Promise.all([one, two])).filter((result) => result.success)).toHaveLength(1);
    }
  });

  it('una cuenta que no existe da un mensaje claro', async () => {
    actAs(await createUser('admin'));
    expect((await deleteUser(randomUUID())).error).toMatch(/no existe/);
  });
});
