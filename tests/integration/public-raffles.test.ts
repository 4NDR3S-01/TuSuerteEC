import { beforeEach, describe, expect, it } from 'vitest';
import { createRaffle, resetDatabase } from './helpers';
import { loadHomeRaffles } from '../../src/lib/queries/public';

beforeEach(resetDatabase);

const now = new Date();
const inDays = (days: number) => new Date(now.getTime() + days * 86_400_000);

describe('sorteos de la portada', () => {
  it('un destacado en pausa no gana a uno abierto', async () => {
    await createRaffle({ title: 'Pausado', is_trending: true, automation_paused_at: new Date() });
    const open = await createRaffle({ title: 'Abierto' });
    const { featured, others } = await loadHomeRaffles(now);
    expect(featured?.id).toBe(open.id);
    expect(others).toEqual([]);
  });

  it('entre abiertos, el que cierra antes queda primero', async () => {
    await createRaffle({ title: 'Tarde', end_date: inDays(9) });
    const soon = await createRaffle({ title: 'Pronto', end_date: inDays(2) });
    const { featured, others } = await loadHomeRaffles(now);
    expect(featured?.id).toBe(soon.id);
    expect(others.map((raffle) => raffle.title)).toEqual(['Tarde']);
  });

  it('sin abiertos gana el próximo en abrir', async () => {
    const next = await createRaffle({ title: 'Próximo', start_date: inDays(2), end_date: inDays(9) });
    const { featured } = await loadHomeRaffles(now);
    expect(featured?.id).toBe(next.id);
  });

  it('sin abiertos gana el que abre antes aunque cierre después', async () => {
    const soon = await createRaffle({ title: 'Abre antes', start_date: inDays(2), end_date: inDays(20) });
    await createRaffle({ title: 'Abre después y cierra antes', start_date: inDays(5), end_date: inDays(8), is_trending: true });
    const { featured, others } = await loadHomeRaffles(now);
    expect(featured?.id).toBe(soon.id);
    expect(others.map((raffle) => raffle.title)).toEqual(['Abre después y cierra antes']);
  });

  it('un activo sin cierre pero con fecha de sorteo pasada no se destaca ni se lista', async () => {
    await createRaffle({ title: 'Resultado pendiente', end_date: null, draw_date: inDays(-1) });
    expect(await loadHomeRaffles(now)).toEqual({ featured: null, others: [] });
    const open = await createRaffle({ title: 'Abierto' });
    const { featured, others } = await loadHomeRaffles(now);
    expect(featured?.id).toBe(open.id);
    expect(others).toEqual([]);
  });

  it('otros no incluye pausados, vencidos ni borradores', async () => {
    const open = await createRaffle({ title: 'Abierto' });
    const other = await createRaffle({ title: 'Otro', end_date: inDays(20) });
    await createRaffle({ title: 'Pausado', automation_paused_at: new Date() });
    await createRaffle({ title: 'Vencido', end_date: inDays(-1), draw_date: inDays(1) });
    await createRaffle({ title: 'Borrador', status: 'draft' });
    const { featured, others } = await loadHomeRaffles(now);
    expect(featured?.id).toBe(open.id);
    expect(others.map((raffle) => raffle.id)).toEqual([other.id]);
  });

  it('con todo vencido o en pausa no destaca nada', async () => {
    await createRaffle({ end_date: inDays(-3), draw_date: inDays(-2) });
    await createRaffle({ automation_paused_at: new Date() });
    expect(await loadHomeRaffles(now)).toEqual({ featured: null, others: [] });
  });

  it('el límite se aplica después de elegir el destacado', async () => {
    for (let i = 1; i <= 10; i += 1) await createRaffle({ title: `Próximo ${i}`, start_date: inDays(i), end_date: inDays(i + 10) });
    const open = await createRaffle({ title: 'Abierto al final', end_date: inDays(30) });
    const { featured, others } = await loadHomeRaffles(now);
    expect(featured?.id).toBe(open.id);
    expect(others).toHaveLength(6);
  });

  it('no filtra datos internos', async () => {
    await createRaffle({ min_tickets: 10 });
    const { featured } = await loadHomeRaffles(now);
    expect(featured).not.toHaveProperty('min_tickets');
  });
});
