import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase } from './helpers';
import { createRaffle as create, setRaffleStatus, updateRaffle, type RaffleInput } from '../../src/lib/actions/admin';

beforeEach(async () => {
  await resetDatabase();
  await createPaymentMethod();
  actAs(await createUser('admin'));
});

const day = 86_400_000;
const input = (overrides: Partial<RaffleInput> = {}): RaffleInput => ({
  title: 'Nuevo', description: null, prize_description: 'Una moto', prize_category: 'vehicles', photos: [], start_date: null,
  end_date: new Date(Date.now() + 5 * day).toISOString(), draw_date: new Date(Date.now() + 9 * day).toISOString(),
  min_tickets: 10, min_amount: 20, entry_mode: 'tickets_only', total_winners: 1, max_entries_per_user: null, ticket_price: 3, is_trending: true, status: 'active', ...overrides,
});
const featured = async () => (await prisma.raffles.findMany({ where: { is_trending: true, status: { not: 'draft' } }, select: { title: true } })).map(({ title }) => title);

describe('un solo sorteo destacado', () => {
  it('al publicar avisa y no guarda nada; aceptando, reemplaza y queda registrado', async () => {
    const old = await createRaffle({ title: 'Actual', is_trending: true });
    expect((await create(input())).error).toMatch(/«Actual» ya está como destacado/);
    expect(await prisma.raffles.count()).toBe(1);

    expect((await create(input({ replaces_featured: [old.id] }))).error).toBeNull();
    expect(await featured()).toEqual(['Nuevo']);
    expect(await prisma.audit_logs.count({ where: { entity_id: old.id, action: 'raffle.update' } })).toBe(1);
  });

  it('un borrador no quita el lugar hasta que se publica', async () => {
    const old = await createRaffle({ title: 'Actual', is_trending: true });
    const { data } = await create(input({ status: 'draft' }));
    expect(await featured()).toEqual(['Actual']);
    expect((await setRaffleStatus(data!.id, 'active')).error).toMatch(/ya está como destacado/);
    expect((await prisma.raffles.findUniqueOrThrow({ where: { id: data!.id } })).status).toBe('draft');
    expect((await setRaffleStatus(data!.id, 'active', [old.id])).error).toBeNull();
    expect(await featured()).toEqual(['Nuevo']);
  });

  it('al editar pregunta igual, y corregir el que ya es destacado no pregunta', async () => {
    const old = await createRaffle({ title: 'Actual', is_trending: true });
    const other = await createRaffle({ title: 'Nuevo' });
    expect((await updateRaffle(other.id, input())).error).toMatch(/ya está como destacado/);
    expect((await updateRaffle(other.id, input({ replaces_featured: [old.id] }))).error).toBeNull();
    expect((await updateRaffle(other.id, input({ title: 'Corregido' }))).error).toBeNull();
    expect(await featured()).toEqual(['Corregido']);
  });

  it('un sorteo terminado no estorba', async () => {
    await createRaffle({ title: 'Viejo', is_trending: true, status: 'completed' });
    expect((await create(input())).error).toBeNull();
  });

  it('dos a la vez: queda uno', async () => {
    const [a, b] = [await createRaffle({ title: 'A' }), await createRaffle({ title: 'B' })];
    const results = await Promise.all([updateRaffle(a.id, input({ title: 'A' })), updateRaffle(b.id, input({ title: 'B' }))]);
    expect(results.filter((result) => result.error === null)).toHaveLength(1);
    expect(await featured()).toHaveLength(1);
  });
});
