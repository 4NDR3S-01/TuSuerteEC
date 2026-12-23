import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser, prisma, resetDatabase } from './helpers';
import { notify } from '../../src/lib/notify';
import { deliverOutbox } from '../../src/lib/mail-outbox';
import { millisecondsUntilNextTick, runTick } from '../../src/worker/tick';

beforeEach(resetDatabase);

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('proceso automático', () => {
  it('dos ciclos simultáneos: solo uno trabaja', async () => {
    const run = vi.fn(async () => { await wait(300); });
    const results = await Promise.all([runTick(new Date(), [{ name: 'a', run }]), runTick(new Date(), [{ name: 'a', run }])]);
    expect(results.filter((result) => result.ran)).toHaveLength(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('el fallo de una tarea no detiene a las demás y queda registrado', async () => {
    const second = vi.fn(async () => {});
    const result = await runTick(new Date(), [{ name: 'rota', run: async () => { throw new Error('ups'); } }, { name: 'sana', run: second }]);
    expect(second).toHaveBeenCalled();
    expect(result.errors).toEqual({ rota: 'ups' });
    expect((await prisma.worker_status.findUniqueOrThrow({ where: { id: 'main' } })).last_errors).toEqual({ rota: 'ups' });
    await runTick(new Date(), []);
    expect((await prisma.worker_status.findUniqueOrThrow({ where: { id: 'main' } })).last_errors).toEqual({});
  });

  it('actualiza el latido', async () => {
    const now = new Date('2027-01-01T12:00:00Z');
    await runTick(now, []);
    expect((await prisma.worker_status.findUniqueOrThrow({ where: { id: 'main' } })).heartbeat_at).toEqual(now);
  });

  it('un correo colgado no retrasa el ciclo de sorteos', async () => {
    vi.stubEnv('SMTP_HOST', 'smtp.test.local');
    const { id: userId } = await createUser();
    await prisma.$transaction((tx) => notify(tx, { userId, title: 'x', message: 'y', email: 'essential', dedupeKey: 'z' }));
    let release: () => void;
    const hung = new Promise<void>((resolve) => { release = resolve; });
    const started = vi.fn();
    const delivery = deliverOutbox(new Date(Date.now() + 1000), async () => { started(); await hung; return { delivered: true }; });
    await vi.waitFor(() => expect(started).toHaveBeenCalled());
    const begin = Date.now();
    expect((await runTick(new Date(), [{ name: 'a', run: async () => {} }])).ran).toBe(true);
    expect(Date.now() - begin).toBeLessThan(2000);
    release!();
    await delivery;
    vi.unstubAllEnvs();
  });

  it('espera 60 s o hasta el próximo sorteo, lo que ocurra antes', () => {
    const now = new Date('2027-01-01T12:00:00Z');
    expect(millisecondsUntilNextTick(now, null)).toBe(60_000);
    expect(millisecondsUntilNextTick(now, new Date(now.getTime() + 12_000))).toBe(12_000);
    expect(millisecondsUntilNextTick(now, new Date(now.getTime() - 5_000))).toBe(0);
  });
});

describe('alertas del proceso', () => {
  it('avisa si no hay latido en 3 minutos y deja de avisar cuando vuelve', async () => {
    const { actAs } = await import('./helpers');
    const { getOpsAlerts } = await import('../../src/lib/actions/ops');
    actAs(await createUser('admin'));
    const hasAlert = async () => (await getOpsAlerts('/administrador')).some((alert) => alert.id === 'worker' && alert.tone === 'danger');
    expect(await hasAlert()).toBe(true);
    await runTick(new Date(Date.now() - 4 * 60_000), []);
    expect(await hasAlert()).toBe(true);
    await runTick(new Date(), []);
    expect(await hasAlert()).toBe(false);
  });

  it('solo el admin envía el correo de prueba, y a su propia dirección', async () => {
    const { actAs } = await import('./helpers');
    const { sendTestMail } = await import('../../src/lib/actions/settings');
    actAs(await createUser('staff'));
    expect((await sendTestMail()).success).toBe(false);
    actAs(await createUser('admin'));
    vi.stubEnv('SMTP_HOST', '');
    expect((await sendTestMail()).error).toMatch(/SMTP/);
    vi.unstubAllEnvs();
  });
});
