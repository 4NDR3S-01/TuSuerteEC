import { access, rm } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { actAs, createUser, prisma, resetDatabase } from './helpers';
import { GET } from '../../src/app/api/files/[...path]/route';
import { POST } from '../../src/app/api/upload/route';
import { variantsDir } from '../../src/lib/file-store';
import { imageInfo } from '../../src/lib/images';
import { UPLOADS_DIR } from '../../src/lib/uploads';

beforeEach(async () => {
  await resetDatabase();
  vi.stubEnv('FILE_STORAGE', undefined);
  vi.stubEnv('VERCEL', '1');
});
afterEach(async () => {
  await rm(variantsDir(), { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const photo = (width = 2000, height = 1500) => sharp({ create: { width, height, channels: 3, background: '#336699' } }).jpeg().toBuffer();

async function upload(user: { id: string; role: string }, folder: string, bytes: Buffer) {
  actAs(user);
  const form = new FormData();
  form.set('folder', folder);
  form.set('file', new File([new Uint8Array(bytes)], 'foto.jpg'));
  const response = await POST(new Request('http://localhost/api/upload', { method: 'POST', body: form }));
  const body = (await response.json()) as { url?: string; error?: string };
  return { status: response.status, body, fileName: body.url?.split('/').pop() ?? '' };
}
const get = (folder: string, fileName: string, query = '') =>
  GET(new Request(`http://localhost/api/files/${folder}/${fileName}${query}`), { params: Promise.resolve({ path: [folder, fileName] }) });

describe('archivos en la base (Vercel)', () => {
  it('sube y sirve la foto del premio sin escribir en uploads/', async () => {
    const { status, body, fileName } = await upload(await createUser('admin'), 'raffle-prizes', await photo());
    expect(status).toBe(200);
    await expect(access(path.join(UPLOADS_DIR, 'raffle-prizes', fileName))).rejects.toThrow();

    actAs(null);
    const original = await get('raffle-prizes', fileName);
    expect(original.status).toBe(200);
    expect(original.headers.get('cdn-cache-control')).toBe('public, max-age=31536000');
    expect((await sharp(Buffer.from(await original.arrayBuffer())).metadata()).width).toBe(2000);

    // Otra instancia no tiene la versión reducida: la crea desde la base
    await rm(variantsDir(), { recursive: true, force: true });
    const small = await get('raffle-prizes', fileName, '?w=480');
    expect((await sharp(Buffer.from(await small.arrayBuffer())).metadata()).width).toBe(480);

    await prisma.uploads.update({ where: { file_name: fileName }, data: { width: null } });
    expect(await imageInfo(body.url!, 'raffle-prizes')).toEqual({ width: 2000, height: 1500, transparent: false });
  });

  it('un comprobante solo lo ve quien puede, y no se puede pedir como foto pública', async () => {
    const buyer = await createUser();
    const bytes = await photo(1000, 800);
    const { fileName } = await upload(buyer, 'payment-receipts', bytes);

    const mine = await get('payment-receipts', fileName);
    expect(Buffer.from(await mine.arrayBuffer()).equals(bytes)).toBe(true);
    expect(mine.headers.get('cache-control')).toBe('private, no-store');
    expect(mine.headers.get('cdn-cache-control')).toBeNull();

    actAs(await createUser());
    expect((await get('payment-receipts', fileName)).status).toBe(404);
    actAs(null);
    expect((await get('payment-receipts', fileName)).status).toBe(404);
    for (const folder of ['raffle-prizes', 'winners-photos', 'payment-qr-codes']) {
      expect((await get(folder, fileName)).status).toBe(404);
      expect((await get(folder, fileName, '?w=480')).status).toBe(404);
    }
  });

  it('limita lo que un cliente sube en un día, no al equipo', async () => {
    const buyer = await createUser();
    const admin = await createUser('admin');
    for (const owner of [buyer, admin]) {
      await prisma.uploads.create({ data: { owner_id: owner.id, folder: 'payment-receipts', file_name: `${owner.id}.jpg`, mime_type: 'image/jpeg', size: 40 * 1024 * 1024 } });
    }
    expect((await upload(buyer, 'payment-receipts', await photo())).status).toBe(429);
    expect((await upload(admin, 'raffle-prizes', await photo())).status).toBe(200);
  });

  it('una foto con mucho detalle queda por debajo de lo que Vercel puede entregar', async () => {
    const noisy = await sharp({ create: { width: 3000, height: 3000, channels: 3, background: '#808080', noise: { type: 'gaussian', mean: 128, sigma: 60 } } }).jpeg({ quality: 80 }).toBuffer();
    const { status, fileName } = await upload(await createUser('admin'), 'raffle-prizes', noisy);
    expect(status).toBe(200);
    expect((await prisma.uploads.findUniqueOrThrow({ where: { file_name: fileName } })).size).toBeLessThan(4_500_000);
  });
});
