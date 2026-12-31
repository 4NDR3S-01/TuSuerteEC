/** Menú, aviso y pie de página: una base caída no puede tumbar las páginas que los llevan */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/lib/db';
import { loadAnnouncement, loadFooter, loadHasPlans } from '../../src/lib/queries/site';
import { resetDatabase } from './helpers';

const fail = async () => { throw new Error('Can\'t reach database server'); };
let logged: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  await resetDatabase();
  logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('con la base disponible', () => {
  it('devuelve el aviso visible y nada si está oculto', async () => {
    expect(await loadAnnouncement()).toBeNull();
    const event = await prisma.live_events.create({ data: { title: 'Sorteo de enero', start_at: new Date(Date.now() + 3_600_000), show_as_alert: true, is_visible: true, status: 'scheduled' } });
    expect(await loadAnnouncement()).toMatchObject({ id: event.id, title: 'Sorteo de enero' });
    await prisma.live_events.update({ where: { id: event.id }, data: { is_visible: false } });
    expect(await loadAnnouncement()).toBeNull();
    expect(logged).not.toHaveBeenCalled();
  });

  it('dice si hay planes que mostrar', async () => {
    await prisma.plans.updateMany({ data: { is_active: false } });
    expect(await loadHasPlans()).toBe(false);
    await prisma.plans.create({ data: { name: 'Plan de prueba', price: 5, interval: 'month', is_active: true } });
    expect(await loadHasPlans()).toBe(true);
  });
});

describe('con la base caída', () => {
  it('el aviso se omite y el error queda registrado', async () => {
    vi.spyOn(prisma.live_events, 'findFirst').mockImplementation(fail as never);
    expect(await loadAnnouncement()).toBeNull();
    expect(logged).toHaveBeenCalledOnce();
  });

  it('el pie sale sin contacto y el menú conserva Planes', async () => {
    vi.spyOn(prisma.app_settings, 'findUnique').mockImplementation(fail as never);
    vi.spyOn(prisma.plans, 'findFirst').mockImplementation(fail as never);
    expect(await loadFooter()).toEqual({ contact: null, organizer: null });
    expect(await loadHasPlans()).toBe(true);
    expect(logged).toHaveBeenCalled();
  });
});
