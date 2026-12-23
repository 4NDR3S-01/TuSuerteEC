import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser, prisma, resetDatabase } from './helpers';
import { notify, notifyTeam } from '../../src/lib/notify';
import { deliverOutbox } from '../../src/lib/mail-outbox';

beforeEach(resetDatabase);
beforeEach(() => vi.stubEnv('SMTP_HOST', 'smtp.test.local'));
afterEach(() => vi.unstubAllEnvs());

const MINUTE = 60_000;
const base = { title: 'Pago aprobado', message: 'Tu boleto es el 000001.', email: 'essential' as const, dedupeKey: 'pago:1' };

describe('avisos', () => {
  it('repetir la misma clave no duplica aviso ni correo', async () => {
    const { id: userId } = await createUser();
    const results = [];
    for (let i = 0; i < 2; i += 1) results.push(await prisma.$transaction((tx) => notify(tx, { ...base, userId })));
    expect(results).toEqual([true, false]);
    expect(await prisma.notifications.count()).toBe(1);
    expect(await prisma.email_outbox.count()).toBe(1);
  });

  it('si la transacción se deshace no queda aviso ni correo', async () => {
    const { id: userId } = await createUser();
    await expect(prisma.$transaction(async (tx) => {
      await notify(tx, { ...base, userId });
      throw new Error('deshacer');
    })).rejects.toThrow('deshacer');
    expect(await prisma.notifications.count()).toBe(0);
    expect(await prisma.email_outbox.count()).toBe(0);
  });

  it('los esenciales ignoran las preferencias y los demás las respetan', async () => {
    const quiet = await createUser();
    const unset = await createUser();
    await prisma.profiles.update({ where: { id: quiet.id }, data: { notification_preferences: { email_raffles: false } } });
    await prisma.$transaction(async (tx) => {
      await notify(tx, { ...base, userId: quiet.id, email: 'raffles', dedupeKey: 'a' });
      await notify(tx, { ...base, userId: quiet.id, email: 'essential', dedupeKey: 'b' });
      await notify(tx, { ...base, userId: unset.id, email: 'raffles', dedupeKey: 'a' });
      await notify(tx, { ...base, userId: unset.id, email: 'none', dedupeKey: 'c' });
    });
    expect(await prisma.notifications.count()).toBe(4);
    expect((await prisma.email_outbox.findMany({ orderBy: { dedupe_key: 'asc' } })).map((mail) => mail.dedupe_key).sort()).toEqual([`a:${unset.id}`, `b:${quiet.id}`].sort());
  });

  it('escapa HTML en el correo', async () => {
    const { id: userId } = await createUser();
    await prisma.$transaction((tx) => notify(tx, { ...base, userId, title: '<b>x</b>' }));
    const mail = await prisma.email_outbox.findFirstOrThrow();
    expect(mail.body_html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(mail.body_html).not.toContain('<b>x</b>');
  });

  it('avisa solo al equipo activo con permiso', async () => {
    const admin = await createUser('admin');
    const suspended = await createUser('admin');
    await prisma.users.update({ where: { id: suspended.id }, data: { suspended_at: new Date() } });
    await createUser('staff');
    await prisma.$transaction((tx) => notifyTeam(tx, 'refunds.manage', { title: 'Devolución', message: 'x', actionUrl: '/administrador', dedupeKey: 'd' }));
    expect((await prisma.notifications.findMany()).map((row) => row.user_id)).toEqual([admin.id]);
  });
});

describe('cola de correo', () => {
  async function queueOne(now: Date) {
    const { id: userId } = await createUser();
    await prisma.$transaction((tx) => notify(tx, { ...base, userId }));
    await prisma.email_outbox.updateMany({ data: { next_attempt_at: now } });
  }

  it('entrega una sola vez aunque dos procesos lean la cola', async () => {
    const now = new Date();
    await queueOne(now);
    const send = vi.fn(async () => ({ delivered: true }));
    await Promise.all([deliverOutbox(now, send), deliverOutbox(now, send)]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await prisma.email_outbox.findFirstOrThrow()).toMatchObject({ status: 'sent', last_error: null });
  });

  it('reintenta a 1, 5, 30 y 120 minutos y al quinto fallo queda failed y alerta al admin', async () => {
    const admin = await createUser('admin');
    let now = new Date();
    await queueOne(now);
    const send = vi.fn(async () => { throw new Error('buzón lleno'); });
    for (const minutes of [1, 5, 30, 120]) {
      await deliverOutbox(now, send);
      const row = await prisma.email_outbox.findFirstOrThrow({ where: { last_error: { not: null } } });
      expect(row.status).toBe('pending');
      expect(row.next_attempt_at.getTime() - now.getTime()).toBe(minutes * MINUTE);
      expect(await deliverOutbox(new Date(row.next_attempt_at.getTime() - 1), send)).toEqual({ sent: 0, failed: 0 });
      now = row.next_attempt_at;
    }
    await deliverOutbox(now, send);
    expect(send).toHaveBeenCalledTimes(5);
    expect(await prisma.email_outbox.findFirstOrThrow({ where: { last_error: { not: null } } })).toMatchObject({ status: 'failed', attempts: 5, last_error: 'buzón lleno' });
    // La alerta va solo a la app: otro correo tampoco llegaría
    expect(await prisma.notifications.count({ where: { user_id: admin.id } })).toBe(1);
    expect(await prisma.email_outbox.count()).toBe(1);
  });

  it('un correo que ya no sirve se descarta en vez de enviarse, también sin SMTP', async () => {
    const { id: userId } = await createUser();
    const now = new Date();
    const deadline = new Date(now.getTime() + 60 * MINUTE);
    await prisma.$transaction(async (tx) => {
      await notify(tx, { ...base, userId, dedupeKey: 'plazo', expiresAt: deadline });
      await notify(tx, { ...base, userId, dedupeKey: 'dinero' });
      await notify(tx, { ...base, userId, email: 'raffles', dedupeKey: 'novedad' });
    });
    const status = async () => Object.fromEntries((await prisma.email_outbox.findMany()).map((mail) => [mail.dedupe_key!.split(':')[0], mail.status]));
    vi.stubEnv('SMTP_HOST', '');
    await deliverOutbox(deadline);
    expect(await status()).toEqual({ plazo: 'expired', dinero: 'pending', novedad: 'pending' });

    vi.stubEnv('SMTP_HOST', 'smtp.test.local');
    const send = vi.fn(async () => ({ delivered: true }));
    await deliverOutbox(new Date(now.getTime() + 10 * 24 * 60 * MINUTE), send);
    expect(await status()).toEqual({ plazo: 'expired', dinero: 'sent', novedad: 'expired' });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('sin SMTP los correos siguen en espera con attempts 0', async () => {
    vi.stubEnv('SMTP_HOST', '');
    const now = new Date();
    await queueOne(now);
    expect(await deliverOutbox(now)).toEqual({ sent: 0, failed: 0 });
    expect(await prisma.email_outbox.findFirstOrThrow()).toMatchObject({ status: 'pending', attempts: 0 });
  });
});
