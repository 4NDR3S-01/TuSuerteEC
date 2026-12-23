import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { createRaffle, createUser, prisma, resetDatabase } from './helpers';

beforeEach(resetDatabase);

/** Vuelve a ejecutar la parte de la migración que completa los datos anteriores */
async function runBackfill() {
  const sql = readFileSync('prisma/migrations/20261222120000_automation/migration.sql', 'utf8').split('-- backfill')[1];
  for (const statement of sql.split(';').map((part) => part.trim()).filter(Boolean)) {
    await prisma.$executeRawUnsafe(statement);
  }
}

describe('migración de automatización', () => {
  it('un ganador anterior conserva su puesto y no tiene plazo', async () => {
    const user = await createUser();
    const raffle = await createRaffle({ status: 'drawn' });
    await prisma.winners.create({ data: { raffle_id: raffle.id, user_id: user.id, prize_position: 2 } });
    await runBackfill();
    expect(await prisma.winners.findFirstOrThrow()).toMatchObject({ draw_order: 2, claim_deadline: null });
  });

  it('marca como elegibles los boletos de sorteos ya cerrados según su modalidad', async () => {
    const user = await createUser();
    const closed = await createRaffle({ status: 'closed', entry_mode: 'subscribers_only' });
    const active = await createRaffle();
    const add = (raffle_id: string, ticket_number: string, entry_source: string) =>
      prisma.raffle_entries.create({ data: { raffle_id, user_id: user.id, ticket_number, entry_source } });
    await add(closed.id, '000001', 'subscription');
    await add(closed.id, '000002', 'manual_purchase');
    await add(active.id, '000001', 'manual_purchase');
    await runBackfill();

    const eligibility = async (raffleId: string) =>
      (await prisma.raffle_entries.findMany({ where: { raffle_id: raffleId }, orderBy: { ticket_number: 'asc' } })).map((entry) => entry.eligible);
    expect(await eligibility(closed.id)).toEqual([true, false]);
    expect(await eligibility(active.id)).toEqual([null]);
  });
});
