import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createPaymentMethod, createRaffle, createUser, prisma, resetDatabase } from './helpers';
import { loadPeople, loadPerson } from '../../src/lib/queries/people';
import { monthlyCsv } from '../../src/lib/queries/reports';

beforeEach(resetDatabase);

describe('personas', () => {
  it('participantes y equipo no se mezclan', async () => {
    const [person, staff, admin] = [await createUser(), await createUser('staff'), await createUser('admin')];
    expect((await loadPeople({ team: false, page: 1 })).rows.map((row) => row.id)).toEqual([person.id]);
    expect((await loadPeople({ team: true, page: 1 })).rows.map((row) => row.id).sort()).toEqual([staff.id, admin.id].sort());
  });

  it('busca por nombre, cédula, correo y teléfono, filtra suspendidos y pagina', async () => {
    const target = await createUser();
    await prisma.profiles.update({ where: { id: target.id }, data: { full_name: 'María Quishpe', phone_number: '0987000111' } });
    await prisma.users.update({ where: { id: target.id }, data: { suspended_at: new Date(), suspension_reason: 'Fraude' } });
    for (let i = 0; i < 26; i += 1) await createUser();
    const profile = await prisma.profiles.findUniqueOrThrow({ where: { id: target.id } });
    for (const q of ['quishpe', profile.id_number, profile.email, '0987000111']) {
      expect((await loadPeople({ team: false, q, page: 1 })).rows.map((row) => row.id), q).toEqual([target.id]);
    }
    const suspended = await loadPeople({ team: false, state: 'suspendidas', page: 1 });
    expect(suspended).toMatchObject({ total: 1, counts: { todas: 27, activas: 26, suspendidas: 1 } });
    const last = await loadPeople({ team: false, page: 9 });
    expect([last.page, last.rows.length]).toEqual([2, 2]);
  });

  it('la ficha reúne lo de esa persona, nada de otra y ningún secreto', async () => {
    const [ana, beto, raffle, method] = [await createUser(), await createUser(), await createRaffle({ title: 'Moto' }), await createPaymentMethod()];
    for (const user of [ana, beto]) {
      const payment = await prisma.payment_transactions.create({ data: { user_id: user.id, payment_method_id: method.id, transaction_type: 'raffle_ticket', amount: 4, raffle_id: raffle.id, status: 'approved', receipt_reference: `REF-${user.id}` } });
      const entry = await prisma.raffle_entries.create({ data: { raffle_id: raffle.id, user_id: user.id, ticket_number: `T-${user.id}` } });
      await prisma.winners.create({ data: { raffle_id: raffle.id, user_id: user.id, entry_id: entry.id, prize_position: 1 } });
      await prisma.refunds.create({ data: { transaction_id: payment.id, user_id: user.id, raffle_id: raffle.id, amount: 4, reason: 'x', account_number_enc: 'CIFRADO', account_last4: '1234' } });
    }
    const person = (await loadPerson(ana.id))!;
    expect(person.raffles).toMatchObject([{ id: raffle.id, title: 'Moto', count: 1, tickets: [`T-${ana.id}`] }]);
    expect([person.payments.length, person.prizes.length, person.refunds.length]).toEqual([1, 1, 1]);
    expect(person.history).toBe(3);
    const json = JSON.stringify(person);
    expect(json).not.toContain(beto.id);
    expect(json).not.toMatch(/password|account_number|CIFRADO|\$2b\$/);
    expect(await loadPerson(randomUUID())).toBeNull();
    expect(await loadPerson('x')).toBeNull();
  });
});

describe('ingresos en CSV', () => {
  it('una fila por mes, con montos que una hoja de cálculo entiende', () => {
    const csv = monthlyCsv([{ month: new Date('2027-01-01T00:00:00Z'), received: 10.5, refunded: 20, net: -9.5, approved: 3, tickets: 5, signups: 2 }]);
    expect(csv.split('\r\n')[1]).toBe(`"2027-01","10.50","20.00","-9.50","3","5","2"`);
  });
});
