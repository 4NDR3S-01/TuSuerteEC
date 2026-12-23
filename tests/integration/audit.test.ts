import { beforeEach, describe, expect, it } from 'vitest';
import { createRaffle, createUser, prisma, resetDatabase } from './helpers';
import { loadAudit } from '../../src/lib/queries/audit';

beforeEach(resetDatabase);

describe('registro', () => {
  it('cuenta cada movimiento en una frase, filtra por tipo, persona y elemento', async () => {
    const [ana, raffle] = [await createUser('admin'), await createRaffle()];
    await prisma.profiles.update({ where: { id: ana.id }, data: { full_name: 'Ana Vera' } });
    await prisma.audit_logs.createMany({ data: [
      { actor_id: ana.id, actor_role: 'admin', action: 'payment.approve', entity_type: 'payment', data: { a: 1 }, ip: '10.0.0.1' },
      { actor_role: 'system', action: 'raffle.sale_end', entity_type: 'raffle', entity_id: raffle.id },
      { actor_id: ana.id, actor_role: 'admin', action: 'mail.retry', entity_type: 'mail' },
    ] });
    const texts = async (params: Partial<Parameters<typeof loadAudit>[0]>) => (await loadAudit({ page: 1, ...params })).rows.map((row) => row.text);
    expect((await texts({})).sort()).toEqual(['Ana Vera aprobó un pago', 'Ana Vera reintentó correos fallidos', 'El sistema cerró la venta de boletos']);
    expect(await texts({ state: 'dinero' })).toEqual(['Ana Vera aprobó un pago']);
    expect(await texts({ state: 'ajustes' })).toEqual(['Ana Vera reintentó correos fallidos']);
    expect(await texts({ q: 'vera' })).toHaveLength(2);
    expect(await texts({ entity: raffle.id })).toEqual(['El sistema cerró la venta de boletos']);
  });
});
