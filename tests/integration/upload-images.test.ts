import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { actAs, createUser, prisma, resetDatabase } from './helpers';
import { GET } from '../../src/app/api/files/[...path]/route';
import { POST } from '../../src/app/api/upload/route';
import * as images from '../../src/lib/images';
import { UPLOADS_DIR } from '../../src/lib/uploads';

// Solo se borran los archivos que crean estas pruebas: `uploads/` guarda archivos reales
const created: string[] = [];
const track = (...files: string[]) => created.push(...files);

afterAll(async () => {
  await Promise.all(created.map((file) => unlink(file).catch(() => undefined)));
});

beforeEach(resetDatabase);

const photo = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#336699' } }).jpeg().toBuffer();

async function upload(user: { id: string; role: string }, folder: string, bytes: Buffer, name = 'foto.jpg') {
  actAs(user);
  const form = new FormData();
  form.set('folder', folder);
  form.set('file', new File([new Uint8Array(bytes)], name));
  const response = await POST(new Request('http://localhost/api/upload', { method: 'POST', body: form }));
  const body = (await response.json()) as { url?: string; error?: string };
  if (body.url) track(path.join(UPLOADS_DIR, ...body.url.replace('/api/files/', '').split('/')));
  return { response, body };
}

async function get(folder: string, fileName: string, query = '') {
  return GET(new Request(`http://localhost/api/files/${folder}/${fileName}${query}`), { params: Promise.resolve({ path: [folder, fileName] }) });
}

const variantPath = (folder: string, fileName: string, width: number) =>
  path.join(UPLOADS_DIR, '.variants', folder, `${fileName.replace(/\.[a-z]+$/, '')}-${width}-q${width <= 960 ? 60 : 78}.webp`);
/** Nombre que tenían las versiones antes de llevar la calidad */
const oldVariantPath = (folder: string, fileName: string, width: number) =>
  path.join(UPLOADS_DIR, '.variants', folder, `${fileName.replace(/\.[a-z]+$/, '')}-${width}.webp`);

async function uploadPrize(size: [number, number] = [2000, 1500]) {
  const admin = await createUser('admin');
  const { response, body } = await upload(admin, 'raffle-prizes', await photo(...size));
  expect(response.status).toBe(200);
  const fileName = body.url!.split('/').pop()!;
  track(variantPath('raffle-prizes', fileName, 480), variantPath('raffle-prizes', fileName, 2400), variantPath('raffle-prizes', fileName, 960));
  return { admin, url: body.url!, fileName };
}

describe('subida de fotos', () => {
  it('guarda un WebP limpio y sus medidas', async () => {
    const { url, fileName } = await uploadPrize([2000, 1500]);
    expect(url).toMatch(/^\/api\/files\/raffle-prizes\/[0-9a-f-]{36}\.webp$/);
    const row = await prisma.uploads.findUniqueOrThrow({ where: { file_name: fileName } });
    expect(row).toMatchObject({ width: 2000, height: 1500, transparent: false, mime_type: 'image/webp' });
  });

  it('rechaza una foto de premio pequeña y no la guarda', async () => {
    const admin = await createUser('admin');
    const { response, body } = await upload(admin, 'raffle-prizes', await photo(700, 500));
    expect(response.status).toBe(400);
    expect(body.error).toContain('muy pequeña');
    expect(await prisma.uploads.count()).toBe(0);
  });

  it('winners-photos acepta fotos pequeñas', async () => {
    const staff = await createUser('staff');
    const { response, body } = await upload(staff, 'winners-photos', await photo(300, 200));
    expect(response.status).toBe(200);
    expect(body.url).toMatch(/\.webp$/);
    track(variantPath('winners-photos', body.url!.split('/').pop()!, 960));
  });

  it('deja lista la versión de 960 px al subir la foto', async () => {
    const { fileName } = await uploadPrize([2000, 1500]);
    const ready = await readFile(variantPath('raffle-prizes', fileName, 960));
    expect((await sharp(ready).metadata()).width).toBe(960);
    const served = Buffer.from(await (await get('raffle-prizes', fileName, '?w=960')).arrayBuffer());
    expect(served.equals(ready)).toBe(true);
  });

  it('si esa versión no se puede crear, la foto se guarda igual', async () => {
    const spy = vi.spyOn(images, 'prepareVariants').mockRejectedValueOnce(new Error('sin espacio'));
    const { url } = await uploadPrize([2000, 1500]);
    expect(spy).toHaveBeenCalledOnce();
    expect(await prisma.uploads.count({ where: { file_name: url.split('/').pop() } })).toBe(1);
    spy.mockRestore();
  });

  it('los códigos QR se guardan sin cambios', async () => {
    const admin = await createUser('admin');
    const original = await photo(300, 300);
    const { body } = await upload(admin, 'payment-qr-codes', original);
    expect(body.url).toMatch(/\.jpg$/);
    const stored = Buffer.from(await (await get('payment-qr-codes', body.url!.split('/').pop()!)).arrayBuffer());
    expect(stored.equals(original)).toBe(true);
  });
});

describe('servir por ancho', () => {
  it('crea la versión una vez y la reutiliza', async () => {
    const { fileName } = await uploadPrize();
    const target = variantPath('raffle-prizes', fileName, 480);

    const first = await get('raffle-prizes', fileName, '?w=480');
    expect(first.status).toBe(200);
    expect(first.headers.get('content-type')).toBe('image/webp');
    expect((await sharp(Buffer.from(await first.arrayBuffer())).metadata()).width).toBe(480);
    const created1 = (await stat(target)).mtimeMs;

    const second = await get('raffle-prizes', fileName, '?w=480');
    expect(second.status).toBe(200);
    expect((await stat(target)).mtimeMs).toBe(created1);
  });

  it('no sirve una versión guardada con otra calidad: crea la nueva', async () => {
    const { fileName } = await uploadPrize([2000, 1500]);
    for (const width of [480, 960, 1600, 2400]) {
      const old = oldVariantPath('raffle-prizes', fileName, width);
      track(old, variantPath('raffle-prizes', fileName, width));
      const stale = await sharp({ create: { width: 32, height: 24, channels: 3, background: '#ff0000' } }).webp({ quality: 88 }).toBuffer();
      await writeFile(old, stale);

      const response = await get('raffle-prizes', fileName, `?w=${width}`);
      const served = Buffer.from(await response.arrayBuffer());
      expect((await sharp(served).metadata()).width).toBe(Math.min(width, 2000));
      expect((await readFile(variantPath('raffle-prizes', fileName, width))).equals(served)).toBe(true);
    }
  });

  it('rechaza anchos no permitidos y sirve el original sin w', async () => {
    const { fileName } = await uploadPrize();
    expect((await get('raffle-prizes', fileName, '?w=481')).status).toBe(400);
    expect((await get('raffle-prizes', fileName, '?w=abc')).status).toBe(400);
    const original = await get('raffle-prizes', fileName);
    expect(original.status).toBe(200);
    expect((await sharp(Buffer.from(await original.arrayBuffer())).metadata()).width).toBe(2000);
  });

  it('no amplía una foto pequeña', async () => {
    const { fileName } = await uploadPrize([900, 900]);
    const response = await get('raffle-prizes', fileName, '?w=2400');
    expect((await sharp(Buffer.from(await response.arrayBuffer())).metadata()).width).toBe(900);
  });

  it('ignora w en carpetas privadas y conserva permisos y no-store', async () => {
    const buyer = await createUser();
    const { body } = await upload(buyer, 'payment-receipts', await photo(1000, 800));
    const fileName = body.url!.split('/').pop()!;

    actAs(null);
    expect((await get('payment-receipts', fileName, '?w=480')).status).toBe(404);

    actAs(buyer);
    const response = await get('payment-receipts', fileName, '?w=480');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect((await sharp(Buffer.from(await response.arrayBuffer())).metadata()).width).toBe(1000);
    const variants = await readdir(path.join(UPLOADS_DIR, '.variants', 'payment-receipts')).catch(() => []);
    expect(variants).toEqual([]);
  });

  it('diez peticiones simultáneas responden 200 y no dejan temporales', async () => {
    const { fileName } = await uploadPrize();
    const responses = await Promise.all(Array.from({ length: 10 }, () => get('raffle-prizes', fileName, '?w=960')));
    expect(responses.map((r) => r.status)).toEqual(Array(10).fill(200));
    const files = await readdir(path.join(UPLOADS_DIR, '.variants', 'raffle-prizes'));
    expect(files.filter((f) => f.startsWith('.tmp-'))).toEqual([]);
  });

  it('un JPG antiguo sin datos también genera su versión', async () => {
    const fileName = `${randomUUID()}.jpg`;
    const dir = path.join(UPLOADS_DIR, 'raffle-prizes');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, fileName), await photo(1800, 1200));
    track(path.join(dir, fileName), variantPath('raffle-prizes', fileName, 480));
    const response = await get('raffle-prizes', fileName, '?w=480');
    expect(response.status).toBe(200);
    expect((await sharp(Buffer.from(await response.arrayBuffer())).metadata()).width).toBe(480);
  });
});
