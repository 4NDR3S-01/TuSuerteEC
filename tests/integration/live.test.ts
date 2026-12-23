import { beforeEach, describe, expect, it } from 'vitest';
import { createRaffle, createUser, prisma, resetDatabase } from './helpers';
import { GET } from '../../src/app/api/sorteos/[id]/estado/route';
import { SYSTEM_ACTOR } from '../../src/lib/audit';
import { loadLiveState } from '../../src/lib/queries/public';
import { createRaffleEntries } from '../../src/lib/raffle/entries';
import { closeRaffle, executeRaffleDraw } from '../../src/lib/raffle/raffle-algorithm';
import { forfeitPrize } from '../../src/lib/raffle/winners';

beforeEach(resetDatabase);

const request = (id: string) => GET(new Request(`http://localhost/api/sorteos/${id}/estado`), { params: Promise.resolve({ id }) });

describe('estado público del sorteo en vivo', () => {
  it('el estado no filtra semilla, apellidos, meta ni ganadores antes del sorteo', async () => {
    const now = new Date();
    const raffle = await createRaffle({ entry_mode: 'tickets_only', min_tickets: 2, total_winners: 1 });
    for (let i = 0; i < 3; i += 1) {
      const user = await createUser();
      await prisma.profiles.update({ where: { id: user.id }, data: { full_name: 'María Fernanda Zambrano' } });
      await prisma.$transaction((tx) => createRaffleEntries(tx, { raffleId: raffle.id, userId: user.id, entrySource: 'manual_purchase', count: 1 }));
    }
    expect(await loadLiveState(raffle.id, now)).toEqual({
      status: 'active', serverNow: now.toISOString(), drawDate: raffle.draw_date!.toISOString(), commitment: null, paused: false, ticketCount: null, winners: [],
    });

    await prisma.$transaction((tx) => closeRaffle(tx, raffle.id, SYSTEM_ACTOR, now));
    const { seed } = await prisma.raffle_draw_secrets.findUniqueOrThrow({ where: { raffle_id: raffle.id } });
    const closed = await loadLiveState(raffle.id, now);
    expect(closed).toMatchObject({ status: 'closed', ticketCount: 3, winners: [] });
    expect(closed!.commitment).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(closed)).not.toContain(seed);

    await executeRaffleDraw(raffle.id, SYSTEM_ACTOR, now);
    const drawn = await loadLiveState(raffle.id, now);
    expect(drawn!.winners).toEqual([{ position: 1, ticket: expect.stringMatching(/^\d{6}$/), name: 'María F.' }]);
    expect(JSON.stringify(drawn)).not.toMatch(/Zambrano|user_id|min_tickets/);

    const winner = await prisma.winners.findFirstOrThrow();
    await forfeitPrize(winner.id, { reason: 'declined', actor: SYSTEM_ACTOR, now });
    const replaced = await loadLiveState(raffle.id, now);
    expect(replaced!.winners).toHaveLength(1);
    expect(replaced!.winners[0].ticket).not.toBe(drawn!.winners[0].ticket);
  });

  it('un borrador o un identificador inválido responden 404', async () => {
    const draft = await createRaffle({ status: 'draft' });
    expect((await request(draft.id)).status).toBe(404);
    expect((await request('no-existe')).status).toBe(404);
  });

  it('responde sin caché del navegador y con la hora actual del servidor', async () => {
    const raffle = await createRaffle();
    const first = await request(raffle.id);
    expect(first.headers.get('cache-control')).toBe('no-store');
    const { serverNow } = await first.json();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(new Date((await (await request(raffle.id)).json()).serverNow).getTime()).toBeGreaterThan(new Date(serverNow).getTime());
  });
});
