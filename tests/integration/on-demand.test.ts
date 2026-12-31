import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRaffle, createUser, prisma, resetDatabase } from './helpers';
import { GET } from '../../src/app/api/proceso/route';
import { loadInbox } from '../../src/lib/ops/inbox';
import { forgetLastLook, runIfDue } from '../../src/worker/on-demand';

beforeEach(async () => {
  await resetDatabase();
  forgetLastLook();
  vi.stubEnv('WORKER_MODE', undefined);
  vi.stubEnv('VERCEL', '1');
});
afterEach(() => vi.unstubAllEnvs());

const MINUTE = 60_000;
const ended = () => createRaffle({ end_date: new Date(Date.now() - 1000), min_tickets: 5, min_amount_cents: 1000 });
const statusOf = async (id: string) => (await prisma.raffles.findUniqueOrThrow({ where: { id } })).postponed_count;

describe('proceso automático en Vercel', () => {
  it('la llamada programada hace avanzar los sorteos y no cuenta nada de ellos', async () => {
    const raffle = await ended();
    const response = await GET();
    expect(await response.json()).toEqual({ ran: true });
    expect(await statusOf(raffle.id)).toBe(1);
  });

  it('como mucho una vez por minuto, también entre servidores distintos', async () => {
    expect(await runIfDue(new Date())).toBe(true);
    const raffle = await ended();
    expect(await runIfDue(new Date())).toBe(false);
    forgetLastLook();
    expect(await runIfDue(new Date())).toBe(false);
    expect(await statusOf(raffle.id)).toBe(0);
    expect(await runIfDue(new Date(Date.now() + MINUTE + 1000))).toBe(true);
    expect(await statusOf(raffle.id)).toBe(1);
  });

  it('muchas visitas a la vez: trabaja una', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => runIfDue(new Date())));
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it('con el programa propio no hace nada', async () => {
    vi.stubEnv('WORKER_MODE', 'process');
    expect(await runIfDue(new Date())).toBe(false);
    expect(await prisma.worker_status.count()).toBe(0);
  });

  it('el panel solo lo da por detenido tras 90 minutos', async () => {
    const admin = await createUser('admin');
    const down = async (minutes: number) => {
      const heartbeat_at = new Date(Date.now() - minutes * MINUTE);
      await prisma.worker_status.upsert({ where: { id: 'main' }, update: { heartbeat_at }, create: { id: 'main', heartbeat_at } });
      return (await loadInbox(admin, new Date())).items.some((item) => item.id === 'worker');
    };
    expect(await down(50)).toBe(false);
    expect(await down(95)).toBe(true);
    vi.stubEnv('WORKER_MODE', 'process');
    expect(await down(5)).toBe(true);
  });
});
