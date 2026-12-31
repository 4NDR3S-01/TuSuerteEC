import { createHash, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getAccountHolder } from '../../../lib/auth/get-user';
import { prisma } from '../../../lib/db';
import { filesInDatabase, saveUpload } from '../../../lib/file-store';
import { ImageError, MIN_PRIZE_SIDE, PHOTO_FOLDERS, prepareVariants, processImage } from '../../../lib/images';
import { checkRateLimit } from '../../../lib/security/rate-limit';
import {
  ALLOWED_MIME_TYPES,
  IMAGE_ONLY_FOLDERS,
  MAX_UPLOAD_BYTES,
  UPLOAD_FOLDERS,
  isUploadFolder,
  sniffMimeType,
} from '../../../lib/uploads';

export const runtime = 'nodejs';

/** Con los archivos en la base, lo que una persona puede subir en un día (el espacio es limitado) */
const DAILY_CLIENT_BYTES = 40 * 1024 * 1024;

export async function POST(request: Request) {
  const user = await getAccountHolder();
  if (!user) {
    return NextResponse.json({ error: 'Tu sesión se cerró. Vuelve a entrar para continuar.' }, { status: 401 });
  }

  if (!checkRateLimit(`upload:${user.id}`, { limit: 30, windowMs: 60 * 60 * 1000 }).allowed) {
    return NextResponse.json({ error: 'Subiste demasiados archivos. Intenta más tarde.' }, { status: 429 });
  }

  // Rechazar cuerpos enormes antes de leerlos
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (declaredLength > MAX_UPLOAD_BYTES + 64 * 1024) {
    return NextResponse.json({ error: 'El archivo supera el tamaño máximo de 10 MB' }, { status: 413 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Solicitud no válida' }, { status: 400 });
  }

  const file = formData.get('file');
  const folder = String(formData.get('folder') ?? '');

  if (!isUploadFolder(folder)) {
    return NextResponse.json({ error: 'Carpeta no válida' }, { status: 400 });
  }

  // Una cuenta suspendida solo puede subir el comprobante de lo que ya pagó
  if (user.suspension && folder !== 'payment-receipts') {
    return NextResponse.json({ error: 'Tu cuenta está suspendida' }, { status: 403 });
  }

  const allowedRoles: readonly string[] = UPLOAD_FOLDERS[folder];
  if (!allowedRoles.includes(user.role)) {
    return NextResponse.json({ error: 'No tienes permiso para subir archivos aquí' }, { status: 403 });
  }

  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'No se recibió ningún archivo' }, { status: 400 });
  }

  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: 'El archivo está vacío o supera el tamaño máximo de 10 MB' }, { status: 400 });
  }

  if (filesInDatabase() && user.role === 'participant') {
    const today = await prisma.uploads.aggregate({ where: { owner_id: user.id, created_at: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } }, _sum: { size: true } });
    if ((today._sum.size ?? 0) + file.size > DAILY_CLIENT_BYTES) {
      return NextResponse.json({ error: 'Subiste demasiados archivos hoy. Intenta mañana.' }, { status: 429 });
    }
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const mimeType = sniffMimeType(bytes);
  const extension = mimeType ? ALLOWED_MIME_TYPES[mimeType] : undefined;
  if (!mimeType || !extension || (mimeType === 'application/pdf' && IMAGE_ONLY_FOLDERS.includes(folder))) {
    return NextResponse.json(
      { error: IMAGE_ONLY_FOLDERS.includes(folder) ? 'Formato no permitido. Usa JPG, PNG, WEBP o GIF.' : 'Formato no permitido. Usa JPG, PNG, WEBP, GIF o PDF.' },
      { status: 400 },
    );
  }

  // Las fotos públicas se limpian (sin EXIF ni GPS) y se guardan siempre como WebP
  let storedBytes: Uint8Array = bytes;
  let storedMime = mimeType;
  let storedExtension = extension;
  let measures: { width: number; height: number; transparent: boolean } | null = null;
  if (PHOTO_FOLDERS.includes(folder)) {
    try {
      const processed = await processImage(bytes, { minSide: folder === 'raffle-prizes' ? MIN_PRIZE_SIDE : undefined });
      storedBytes = processed.bytes;
      storedMime = 'image/webp';
      storedExtension = 'webp';
      measures = { width: processed.width, height: processed.height, transparent: processed.transparent };
    } catch (error) {
      if (error instanceof ImageError) return NextResponse.json({ error: error.message }, { status: 400 });
      throw error;
    }
  }

  const fileName = `${randomUUID()}.${storedExtension}`;
  await saveUpload(
    { owner_id: user.id, folder, file_name: fileName, mime_type: storedMime, size: storedBytes.byteLength, sha256: folder === 'payment-receipts' ? createHash('sha256').update(storedBytes).digest('hex') : null, ...measures },
    storedBytes,
  );
  // Si no se puede adelantar, la foto sigue sirviendo: se crea la primera vez que se pida
  if (PHOTO_FOLDERS.includes(folder)) await prepareVariants(folder, fileName).catch(() => undefined);

  return NextResponse.json({ url: `/api/files/${folder}/${fileName}`, ...measures });
}
