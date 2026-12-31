import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Prisma } from '@prisma/client';
import { prisma } from './db';
import { UPLOADS_DIR, type UploadFolder } from './uploads';

/**
 * Dónde se guardan los archivos subidos: en la carpeta `uploads/` o, si el servidor no tiene disco propio
 * (Vercel), en la base de datos. `FILE_STORAGE` (`disk` o `database`) lo fija a mano.
 */
export function filesInDatabase(): boolean {
  const chosen = process.env.FILE_STORAGE;
  if (chosen === 'database' || chosen === 'disk') return chosen === 'database';
  return Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
}

/** Versiones reducidas: se pueden volver a crear, así que sin disco propio basta la carpeta temporal */
export function variantsDir(): string {
  return filesInDatabase() ? path.join(os.tmpdir(), 'tusuerte-variants') : path.join(UPLOADS_DIR, '.variants');
}

/** Guarda el archivo y su registro */
export async function saveUpload(row: Omit<Prisma.uploadsUncheckedCreateInput, 'folder' | 'file'> & { folder: UploadFolder }, bytes: Uint8Array): Promise<void> {
  if (filesInDatabase()) {
    await prisma.uploads.create({ data: { ...row, file: { create: { data: new Uint8Array(bytes) } } } });
    return;
  }
  const dir = path.join(UPLOADS_DIR, row.folder);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, row.file_name), bytes);
  await prisma.uploads.create({ data: row });
}

/** Lee un archivo; lanza un error si no existe. `folder` y `fileName` deben venir ya validados. */
export async function readUpload(folder: UploadFolder, fileName: string): Promise<Buffer> {
  if (!filesInDatabase()) return readFile(path.join(UPLOADS_DIR, folder, fileName));
  // La carpeta decide quién puede verlo: un comprobante no se puede pedir como si fuera una foto pública
  const file = await prisma.upload_files.findFirst({ where: { file_name: fileName, upload: { folder } }, select: { data: true } });
  if (!file) throw new Error('El archivo no existe');
  return Buffer.from(file.data);
}
