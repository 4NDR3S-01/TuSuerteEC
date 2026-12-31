import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { prisma } from './db';
import { readUpload, variantsDir } from './file-store';
import { START_WIDTH } from './image-url';
import { fileNameFromUrl, safeStoredFileUrl, type UploadFolder } from './uploads';

/** Lado mayor mínimo de la foto de un premio */
export const MIN_PRIZE_SIDE = 800;
/** Lado mayor máximo que se conserva al subir */
export const MAX_IMAGE_SIDE = 3000;
/** Peso máximo de una foto guardada: Vercel no entrega respuestas de más de 4,5 MB */
const MAX_STORED_BYTES = 4_000_000;

/** Carpetas de fotos públicas: se limpian al subir y se sirven por ancho */
export const PHOTO_FOLDERS: readonly UploadFolder[] = ['raffle-prizes', 'winners-photos'];

/** Cómo se guardan las versiones reducidas. En las chicas importa más que lleguen rápido. */
const variantFormat = (width: number) => (width <= START_WIDTH ? { quality: 60, effort: 6 } : { quality: 78 });

export class ImageError extends Error {}

export type ProcessedImage = { bytes: Buffer; width: number; height: number; transparent: boolean };

/**
 * Limpia una foto: aplica la orientación, quita EXIF y GPS, limita el tamaño y la guarda siempre como WebP.
 */
export async function processImage(bytes: Uint8Array, opts: { minSide?: number }): Promise<ProcessedImage> {
  let output: Buffer;
  let width: number;
  let height: number;
  let transparent: boolean;
  try {
    const encode = (quality: number) =>
      sharp(bytes)
        .rotate()
        .resize({ width: MAX_IMAGE_SIDE, height: MAX_IMAGE_SIDE, fit: 'inside', withoutEnlargement: true })
        .webp({ quality })
        .toBuffer({ resolveWithObject: true });
    let result = await encode(88);
    for (const quality of [75, 60, 45]) {
      if (result.data.byteLength <= MAX_STORED_BYTES) break;
      result = await encode(quality);
    }
    output = result.data;
    width = result.info.width;
    height = result.info.height;
    transparent = !(await sharp(output).stats()).isOpaque;
  } catch {
    throw new ImageError('No se pudo leer la imagen. Puede estar dañada: prueba con otra.');
  }

  if (opts.minSide && Math.max(width, height) < opts.minSide) {
    throw new ImageError(`La foto es muy pequeña: usa una de al menos ${opts.minSide} píxeles en su lado mayor.`);
  }
  return { bytes: output, width, height, transparent };
}

/**
 * Devuelve la foto reducida al ancho pedido (WebP). La crea la primera vez y la guarda para reutilizarla.
 * `folder` y `fileName` deben venir ya validados (`isUploadFolder`, `isStoredFileName`).
 */
export async function readVariant(folder: UploadFolder, fileName: string, width: number): Promise<Buffer> {
  const variantDir = path.join(variantsDir(), folder);
  // La calidad va en el nombre: si cambia, las versiones anteriores dejan de usarse
  const format = variantFormat(width);
  const variantPath = path.join(variantDir, `${fileName.replace(/\.[a-z]+$/, '')}-${width}-q${format.quality}.webp`);
  try {
    return await readFile(variantPath);
  } catch {
    // Todavía no existe: se crea
  }

  const original = await readUpload(folder, fileName);
  const data = await sharp(original)
    .rotate()
    .resize({ width, withoutEnlargement: true })
    .webp(format)
    .toBuffer();

  // Se escribe en un archivo temporal y se renombra: nadie lee una versión a medias
  await mkdir(variantDir, { recursive: true });
  const temporary = path.join(variantDir, `.tmp-${randomUUID()}`);
  try {
    await writeFile(temporary, data);
    await rename(temporary, variantPath);
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
  return data;
}

/** Deja lista al subir la versión con que empieza la portada en el celular: la primera visita no espera a que se cree. */
export async function prepareVariants(folder: UploadFolder, fileName: string): Promise<void> {
  await readVariant(folder, fileName, START_WIDTH);
}

/** Medidas de una foto subida. Si es antigua y no tiene datos, se leen del archivo y se guardan. */
export async function imageInfo(url: string, folder: UploadFolder): Promise<{ width: number; height: number; transparent: boolean } | null> {
  if (!safeStoredFileUrl(url, folder)) return null;
  const fileName = fileNameFromUrl(url);
  const upload = await prisma.uploads.findUnique({ where: { file_name: fileName }, select: { folder: true, width: true, height: true, transparent: true } });
  if (upload && upload.folder === folder && upload.width != null && upload.height != null && upload.transparent != null) {
    return { width: upload.width, height: upload.height, transparent: upload.transparent };
  }

  try {
    const file = sharp(await readUpload(folder, fileName));
    const { width, height } = await file.metadata();
    if (!width || !height) return null;
    const info = { width, height, transparent: !(await file.stats()).isOpaque };
    if (upload?.folder === folder) {
      await prisma.uploads.update({ where: { file_name: fileName }, data: info });
    }
    return info;
  } catch {
    return null;
  }
}
