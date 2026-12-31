import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createRaffle, createUser, prisma, resetDatabase } from './helpers';
import { GET } from '../../src/app/api/reportes/[tipo]/route';

beforeEach(resetDatabase);

const download = (tipo: string, query = '') => GET(new Request(`http://localhost/api/reportes/${tipo}${query}`), { params: Promise.resolve({ tipo }) });

describe('descarga de ganadores', () => {
  it('exige sesión y permiso', async () => {
    actAs(null);
    expect((await download('ganadores')).status).toBe(401);
    actAs(await createUser());
    expect((await download('ganadores')).status).toBe(403);
    actAs(await createUser('staff'));
    expect((await download('ganadores')).status).toBe(200);
    expect((await download('no-existe')).status).toBe(404);
  });

  it('respeta los filtros, incluye todo y neutraliza fórmulas', async () => {
    const [moto, viaje, buyer] = [await createRaffle({ status: 'drawn', title: 'Moto' }), await createRaffle({ status: 'drawn', title: 'Viaje' }), await createUser()];
    await prisma.profiles.update({ where: { id: buyer.id }, data: { full_name: '=HYPERLINK("x")' } });
    for (let i = 1; i <= 27; i += 1) await prisma.winners.create({ data: { raffle_id: moto.id, user_id: buyer.id, status: 'accepted', prize_position: i } });
    await prisma.winners.create({ data: { raffle_id: viaje.id, user_id: buyer.id, status: 'accepted', prize_position: 1 } });
    actAs(await createUser('staff'));
    const response = await download('ganadores', `?sorteo=${moto.id}&estado=open`);
    expect(response.headers.get('content-type')).toContain('text/csv');
    expect(response.headers.get('cache-control')).toContain('no-store');
    const lines = (await response.text()).split('\r\n');
    expect(lines).toHaveLength(28);
    expect(lines[1]).toContain(`"'=HYPERLINK(""x"")"`);
    expect(lines.join()).not.toContain('Viaje');
  });
});

describe('descarga de ingresos', () => {
  it('solo quien ve reportes', async () => {
    actAs(null);
    expect((await download('ingresos')).status).toBe(401);
    actAs(await createUser('staff'));
    expect((await download('ingresos')).status).toBe(403);
    expect((await download('personas')).status).toBe(403);
    actAs(await createUser('admin'));
    const response = await download('ingresos');
    expect(response.status).toBe(200);
    expect((await response.text()).split('\r\n')).toHaveLength(7);
    await prisma.profiles.updateMany({ where: { role: 'staff' }, data: { full_name: '+1' } });
    const team = await (await download('personas')).text();
    expect(team).toContain(`"'+1"`);
    expect(await (await download('personas', '?estado=participantes')).text()).not.toContain('@test.local');
  });
});
