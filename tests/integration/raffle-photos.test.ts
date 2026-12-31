import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase } from './helpers';
import { createRaffle as createRaffleAction, updateRaffle, type RaffleInput } from '../../src/lib/actions/admin';
import { getPublicRaffle } from '../../src/lib/queries/public';
import { createRaffleEntries } from '../../src/lib/raffle/entries';

// Publicar exige una forma de pago activa
beforeEach(async () => {
  await resetDatabase();
  await createPaymentMethod();
});

const NOW = Date.now();
const day = 86_400_000;

function input(overrides: Partial<RaffleInput> = {}): RaffleInput {
  return {
    title: 'Moto', description: null, prize_description: 'Una moto', prize_category: 'vehicles', photos: [],
    start_date: new Date(NOW - 1000).toISOString(), end_date: new Date(NOW + 5 * day).toISOString(), draw_date: new Date(NOW + 7 * day).toISOString(),
    min_tickets: 10, min_amount: 20, entry_mode: 'tickets_only', total_winners: 2, max_entries_per_user: null, ticket_price: 3,
    ...overrides,
  };
}

/** Una foto subida (solo su registro: las medidas salen de la base, no hace falta el archivo) */
async function prize(ownerId: string, size: { width: number; height: number; transparent?: boolean } = { width: 2000, height: 1500 }, extension = 'webp') {
  const fileName = `${randomUUID()}.${extension}`;
  await prisma.uploads.create({ data: { owner_id: ownerId, folder: 'raffle-prizes', file_name: fileName, mime_type: `image/${extension}`, size: 1000, transparent: false, ...size } });
  return `/api/files/raffle-prizes/${fileName}`;
}

const urls = async (raffleId: string) => (await prisma.raffle_photos.findMany({ where: { raffle_id: raffleId }, orderBy: { position: 'asc' } })).map((photo) => photo.url);

async function adminWithPhotos(count = 3) {
  const admin = await createUser('admin');
  actAs(admin);
  const list = await Promise.all(Array.from({ length: count }, () => prize(admin.id)));
  return { admin, list, photos: list.map((url, index) => ({ url, caption: index === 0 ? 'Frente' : null })) };
}

describe('fotos del sorteo', () => {
  it('guarda las fotos en orden e image_url es la primera; invertir el orden lo cambia; quitar todas lo deja nulo', async () => {
    const { list, photos } = await adminWithPhotos(3);
    expect((await createRaffleAction(input({ photos }))).error).toBeNull();
    const raffle = await prisma.raffles.findFirstOrThrow();
    expect(await urls(raffle.id)).toEqual(list);
    expect(raffle.image_url).toBe(list[0]);
    expect((await prisma.raffle_photos.findFirstOrThrow({ where: { position: 0 } })).caption).toBe('Frente');

    const version = raffle.updated_at.toISOString();
    expect((await updateRaffle(raffle.id, input({ photos: [...photos].reverse(), version }))).error).toBeNull();
    expect(await urls(raffle.id)).toEqual([...list].reverse());
    expect((await prisma.raffles.findUniqueOrThrow({ where: { id: raffle.id } })).image_url).toBe(list[2]);

    expect((await updateRaffle(raffle.id, input({ photos: [] }))).error).toBeNull();
    expect(await urls(raffle.id)).toEqual([]);
    expect((await prisma.raffles.findUniqueOrThrow({ where: { id: raffle.id } })).image_url).toBeNull();
  });

  it('rechaza más de 8 fotos, textos largos y direcciones ajenas o repetidas sin guardar nada', async () => {
    const { admin, list } = await adminWithPhotos(1);
    const many = await Promise.all(Array.from({ length: 9 }, () => prize(admin.id)));
    const attempt = (photos: Array<{ url: string; caption: string | null }>) => createRaffleAction(input({ photos }));
    expect((await attempt(many.map((url) => ({ url, caption: null })))).error).toBe('Puedes subir hasta 8 fotos por sorteo.');
    expect((await attempt([{ url: list[0], caption: 'x'.repeat(81) }])).error).toBeTruthy();
    expect((await attempt([{ url: 'https://evil.com/x.webp', caption: null }])).error).toMatch(/foto/);
    expect((await attempt([{ url: list[0].replace('raffle-prizes', 'winners-photos'), caption: null }])).error).toMatch(/foto/);
    expect((await attempt([{ url: list[0], caption: null }, { url: list[0], caption: null }])).error).toMatch(/foto/);
    expect((await attempt([{ url: `/api/files/raffle-prizes/${randomUUID()}.webp`, caption: null }])).error).toMatch(/foto/);
    expect(await prisma.raffles.count()).toBe(0);
    expect(await prisma.raffle_photos.count()).toBe(0);
  });

  it('las medidas salen del servidor aunque el cliente envíe otras', async () => {
    const admin = await createUser('admin');
    actAs(admin);
    const url = await prize(admin.id, { width: 1200, height: 900, transparent: true });
    const lie = { url, caption: null, width: 5, height: 5, transparent: false } as { url: string; caption: null };
    expect((await createRaffleAction(input({ photos: [lie] }))).error).toBeNull();
    expect(await prisma.raffle_photos.findFirstOrThrow()).toMatchObject({ width: 1200, height: 900, transparent: true });
  });

  it('staff y participante no pueden cambiar fotos', async () => {
    const { list } = await adminWithPhotos(1);
    const raffle = await createRaffle();
    for (const role of ['staff', 'participant'] as const) {
      actAs(await createUser(role));
      expect((await updateRaffle(raffle.id, input({ photos: [{ url: list[0], caption: null }] }))).error).toBeTruthy();
    }
    expect(await prisma.raffle_photos.count()).toBe(0);
  });

  it('una versión antigua da error de versión y las fotos no cambian', async () => {
    const { list, photos } = await adminWithPhotos(2);
    await createRaffleAction(input({ photos: [photos[0]] }));
    const raffle = await prisma.raffles.findFirstOrThrow();
    const result = await updateRaffle(raffle.id, input({ photos, version: new Date(raffle.updated_at.getTime() - 60_000).toISOString() }));
    expect(result.error).toMatch(/cambió mientras/);
    expect(await urls(raffle.id)).toEqual([list[0]]);
  });

  it('un sorteo con una foto anterior que no es nuestra se puede editar: la foto sin cambios se conserva, las nuevas se validan', async () => {
    const { list } = await adminWithPhotos(1);
    const legacy = 'https://viejo.example.com/premio.png';
    const raffle = await createRaffle({ image_url: legacy, draw_date: new Date(NOW + 9 * day) });
    await prisma.raffle_photos.create({ data: { raffle_id: raffle.id, url: legacy, position: 0 } });
    const before = await prisma.raffles.findUniqueOrThrow({ where: { id: raffle.id } });
    const base = { start_date: before.start_date!.toISOString(), end_date: before.end_date!.toISOString(), draw_date: before.draw_date!.toISOString(), entry_mode: 'hybrid', ticket_price: 2, min_tickets: 5, min_amount: 10, total_winners: 1, prize_category: null };
    const legacyPhoto = { url: legacy, caption: 'Anterior' };

    expect((await updateRaffle(raffle.id, input({ ...base, title: 'Nuevo título', photos: [legacyPhoto] }))).error).toBeNull();
    expect(await urls(raffle.id)).toEqual([legacy]);
    expect((await updateRaffle(raffle.id, input({ ...base, photos: [legacyPhoto, { url: list[0], caption: null }] }))).error).toBeNull();
    expect(await urls(raffle.id)).toEqual([legacy, list[0]]);
    expect((await updateRaffle(raffle.id, input({ ...base, photos: [legacyPhoto, { url: 'https://otro.example.com/x.png', caption: null }] }))).error).toMatch(/foto/);
    expect(await urls(raffle.id)).toEqual([legacy, list[0]]);
  });

  it('una foto subida antes en JPG o PNG sigue siendo válida', async () => {
    const admin = await createUser('admin');
    actAs(admin);
    const url = await prize(admin.id, { width: 1000, height: 1000 }, 'png');
    expect((await createRaffleAction(input({ photos: [{ url, caption: null }] }))).error).toBeNull();
  });
});

describe('fotos y monto con participaciones', () => {
  async function raffleWithParticipant(overrides: Parameters<typeof createRaffle>[0] = {}) {
    const admin = await createUser('admin');
    const raffle = await createRaffle({ prize_category: 'cash', cash_amount: 500, entry_mode: 'tickets_only', ticket_price: 3, min_tickets: 10, min_amount_cents: 2000, total_winners: 2, ...overrides, status: 'active' });
    const buyer = await createUser();
    await prisma.$transaction((tx) => createRaffleEntries(tx, { raffleId: raffle.id, userId: buyer.id, entrySource: 'manual_purchase', count: 1 }));
    if (overrides.status && overrides.status !== 'active') await prisma.raffles.update({ where: { id: raffle.id }, data: { status: overrides.status as string } });
    actAs(admin);
    const same = (extra: Partial<RaffleInput> = {}) => input({
      title: raffle.title, prize_description: raffle.prize_description, prize_category: 'cash', cash_amount: raffle.cash_amount,
      start_date: raffle.start_date!.toISOString(), end_date: raffle.end_date!.toISOString(), draw_date: raffle.draw_date!.toISOString(), ...extra,
    });
    return { admin, raffle, same };
  }

  it('cambiar fotos se permite y queda en la auditoría como fotos', async () => {
    const { admin, raffle, same } = await raffleWithParticipant();
    const url = await prize(admin.id);
    expect((await updateRaffle(raffle.id, same({ photos: [{ url, caption: null }] }))).error).toBeNull();
    expect(await urls(raffle.id)).toEqual([url]);
    const log = await prisma.audit_logs.findFirstOrThrow({ where: { action: 'raffle.update' } });
    expect(Object.keys((log.data as { changes: object }).changes)).toEqual(['photos']);
  });

  it('cambiar el monto da error, incluso de vacío a un valor', async () => {
    const { raffle, same } = await raffleWithParticipant();
    expect((await updateRaffle(raffle.id, same({ cash_amount: 600 }))).error).toBe('No puedes cambiar el premio: ya hay participaciones o pagos.');
    const empty = await raffleWithParticipant({ cash_amount: null });
    expect((await updateRaffle(empty.raffle.id, empty.same({ cash_amount: 100 }))).error).toBe('No puedes cambiar el premio: ya hay participaciones o pagos.');
    expect((await prisma.raffles.findUniqueOrThrow({ where: { id: empty.raffle.id } })).cash_amount).toBeNull();
    expect((await updateRaffle(raffle.id, same())).error).toBeNull();
  });

  it('en un sorteo realizado el monto tampoco cambia', async () => {
    const { raffle, same } = await raffleWithParticipant({ status: 'drawn' });
    expect((await updateRaffle(raffle.id, same({ cash_amount: 600 }))).error).toBe('El sorteo ya se ejecutó: solo puedes editar textos e imagen.');
    expect((await prisma.raffles.findUniqueOrThrow({ where: { id: raffle.id } })).cash_amount).toBe(500);
    // La misma edición con el monto sin cambiar no se rechaza por el monto
    expect((await updateRaffle(raffle.id, same({ title: 'Título nuevo' }))).error).toBeNull();
    expect((await prisma.raffles.findUniqueOrThrow({ where: { id: raffle.id } })).cash_amount).toBe(500);
  });
});

describe('monto del premio', () => {
  it('se guarda solo con la categoría de dinero', async () => {
    actAs(await createUser('admin'));
    await createRaffleAction(input({ prize_category: 'cash', cash_amount: 250.456 }));
    await createRaffleAction(input({ prize_category: 'vehicles', cash_amount: 250 }));
    const amounts = (await prisma.raffles.findMany({ orderBy: { created_at: 'asc' } })).map((raffle) => [raffle.prize_category, raffle.cash_amount]);
    expect(amounts).toEqual([['cash', 250.46], ['vehicles', null]]);
  });

  it('debe ser mayor que cero', async () => {
    actAs(await createUser('admin'));
    expect((await createRaffleAction(input({ prize_category: 'cash', cash_amount: 0 }))).error).toMatch(/monto/);
    expect((await createRaffleAction(input({ prize_category: 'cash', cash_amount: -5 }))).error).toMatch(/monto/);
  });
});

describe('lectura pública', () => {
  it('trae las fotos por posición y el monto', async () => {
    const { photos } = await adminWithPhotos(2);
    await createRaffleAction(input({ prize_category: 'cash', cash_amount: 100, status: 'active', photos }));
    const raffle = await prisma.raffles.findFirstOrThrow();
    const pub = await getPublicRaffle(raffle.id);
    expect(pub?.cash_amount).toBe(100);
    expect(pub?.photos).toEqual([
      { url: photos[0].url, caption: 'Frente', width: 2000, height: 1500, transparent: false },
      { url: photos[1].url, caption: null, width: 2000, height: 1500, transparent: false },
    ]);
  });
});

describe('migración de fotos', () => {
  const backfill = readFileSync('prisma/migrations/20261228130000_raffle_photos/migration.sql', 'utf8').split('-- backfill')[1].trim();

  it('crea una foto en la posición 0 con las medidas conocidas y no duplica', async () => {
    const admin = await createUser('admin');
    const url = await prize(admin.id, { width: 900, height: 600 });
    const raffle = await createRaffle({ image_url: url });
    const without = await createRaffle({ image_url: null });
    await prisma.$executeRawUnsafe(backfill);
    await prisma.$executeRawUnsafe(backfill);
    expect(await prisma.raffle_photos.findMany({ where: { raffle_id: raffle.id } })).toMatchObject([{ url, position: 0, width: 900, height: 600, transparent: false }]);
    expect(await prisma.raffle_photos.count({ where: { raffle_id: without.id } })).toBe(0);
  });
});
