import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createUser, prisma, resetDatabase } from './helpers';
import { dismissMail, retryAllMails, retryMail } from '../../src/lib/actions/settings';
import { listFailedMails } from '../../src/lib/mail-outbox';

beforeEach(resetDatabase);

const DAY = 86_400_000;
const createMail = (status = 'failed') =>
  prisma.email_outbox.create({ data: { to_email: 'ana@test.local', subject: 'Pago aprobado', body_text: 'secreto', body_html: 'secreto', status, attempts: 5, last_error: 'buzón lleno', expires_at: new Date(Date.now() - DAY) } });
const load = (id: string) => prisma.email_outbox.findUniqueOrThrow({ where: { id } });

describe('correos fallidos', () => {
  it('reintentar lo devuelve a la cola con tres días por delante', async () => {
    const admin = await createUser('admin');
    actAs(admin);
    const mail = await createMail();
    expect(await retryMail(mail.id)).toEqual({ success: true });
    const row = await load(mail.id);
    expect(row).toMatchObject({ status: 'pending', attempts: 0 });
    expect(row.next_attempt_at.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
    expect(Math.abs(row.expires_at!.getTime() - Date.now() - 3 * DAY)).toBeLessThan(10_000);
    expect(await prisma.audit_logs.count({ where: { action: 'mail.retry', actor_id: admin.id, entity_id: mail.id } })).toBe(1);
  });

  it('un aviso con plazo propio que ya pasó no se vuelve a enviar', async () => {
    actAs(await createUser('admin'));
    const mail = await createMail();
    await prisma.email_outbox.update({ where: { id: mail.id }, data: { dedupe_key: 'prize-claim:x', deadline: new Date(Date.now() - DAY) } });
    expect(await retryMail(mail.id)).toMatchObject({ success: false, error: expect.stringContaining('plazo') });
    expect((await load(mail.id)).status).toBe('failed');
    const later = await createMail();
    const deadline = new Date(Date.now() + DAY);
    await prisma.email_outbox.update({ where: { id: later.id }, data: { deadline } });
    expect(await retryAllMails()).toEqual({ success: true });
    expect([(await load(mail.id)).status, (await load(later.id)).status]).toEqual(['failed', 'pending']);
    expect((await load(later.id)).expires_at).toEqual(deadline);
  });

  it('descartar lo deja vencido y registrado', async () => {
    actAs(await createUser('admin'));
    const mail = await createMail();
    expect(await dismissMail(mail.id)).toEqual({ success: true });
    expect((await load(mail.id)).status).toBe('expired');
    expect(await prisma.audit_logs.count({ where: { action: 'mail.dismiss' } })).toBe(1);
  });

  it('solo actúa sobre los fallidos', async () => {
    actAs(await createUser('admin'));
    for (const status of ['pending', 'sent', 'expired']) {
      const mail = await createMail(status);
      expect((await retryMail(mail.id)).success, status).toBe(false);
      expect((await dismissMail(mail.id)).success, status).toBe(false);
      expect(await load(mail.id)).toMatchObject({ status, attempts: 5 });
    }
    expect((await retryMail(randomUUID())).success).toBe(false);
    expect((await retryMail('x')).success).toBe(false);
  });

  it('reintentar todos deja un solo registro', async () => {
    actAs(await createUser('admin'));
    const [a, b, sent] = [await createMail(), await createMail(), await createMail('sent')];
    expect(await retryAllMails()).toEqual({ success: true });
    expect([(await load(a.id)).status, (await load(b.id)).status, (await load(sent.id)).status]).toEqual(['pending', 'pending', 'sent']);
    expect((await prisma.audit_logs.findMany({ where: { action: 'mail.retry' } })).map((row) => row.data)).toEqual([{ count: 2 }]);
  });

  it('solo el administrador', async () => {
    const mail = await createMail();
    for (const user of [await createUser('staff'), await createUser(), null]) {
      actAs(user);
      expect([(await retryMail(mail.id)).success, (await dismissMail(mail.id)).success, (await retryAllMails()).success]).toEqual([false, false, false]);
    }
    expect((await load(mail.id)).status).toBe('failed');
  });

  it('la lista dice a quién y por qué, sin el contenido', async () => {
    const mail = await createMail();
    await createMail('sent');
    const list = await listFailedMails(1);
    expect(list).toMatchObject({ total: 1, page: 1, rows: [{ id: mail.id, to: 'ana@test.local', subject: 'Pago aprobado', error: 'buzón lleno' }] });
    expect(JSON.stringify(list)).not.toContain('secreto');
  });
});
