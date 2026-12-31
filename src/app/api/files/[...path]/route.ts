import { NextResponse } from 'next/server';
import { getCurrentUser } from '../../../../lib/auth/get-user';
import { can } from '../../../../lib/auth/roles';
import { prisma } from '../../../../lib/db';
import { readUpload } from '../../../../lib/file-store';
import { IMAGE_WIDTHS } from '../../../../lib/image-url';
import { PHOTO_FOLDERS, readVariant } from '../../../../lib/images';
import { ALLOWED_MIME_TYPES, PRIVATE_UPLOAD_FOLDERS, isStoredFileName, isUploadFolder, type UploadFolder } from '../../../../lib/uploads';

export const runtime = 'nodejs';

const MIME_BY_EXTENSION = Object.fromEntries(
  Object.entries(ALLOWED_MIME_TYPES).map(([mime, ext]) => [ext, mime]),
);

function notFound() {
  return NextResponse.json({ error: 'Archivo no encontrado' }, { status: 404 });
}

/** ¿Puede esta persona ver un archivo privado? */
async function canOpenPrivateFile(user: { id: string; role: string }, folder: UploadFolder, fileName: string) {
  if (folder === 'refund-receipts') {
    if (can(user.role, 'refunds.manage')) return true;
    return (await prisma.refunds.count({ where: { user_id: user.id, receipt_url: `/api/files/${folder}/${fileName}` } })) > 0;
  }
  if (can(user.role, 'payments.review')) return true;
  const upload = await prisma.uploads.findUnique({ where: { file_name: fileName }, select: { owner_id: true } });
  return upload?.owner_id === user.id;
}

export async function GET(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const segments = (await params).path;

  // Solo se aceptan rutas del tipo <carpeta>/<uuid>.<ext>, sin subdirectorios ni "..".
  if (segments.length !== 2 || !isUploadFolder(segments[0]) || !isStoredFileName(segments[1])) {
    return notFound();
  }

  const [folder, fileName] = segments;
  const extension = fileName.split('.').pop() ?? '';
  const contentType = MIME_BY_EXTENSION[extension];
  if (!contentType) return notFound();

  const isPrivate = PRIVATE_UPLOAD_FOLDERS.includes(folder);

  // `?w=` solo aplica a las fotos públicas; en el resto se ignora
  let variantWidth: number | null = null;
  const requestedWidth = new URL(request.url).searchParams.get('w');
  if (requestedWidth !== null && PHOTO_FOLDERS.includes(folder)) {
    const width = Number(requestedWidth);
    if (!(IMAGE_WIDTHS as readonly number[]).includes(width)) {
      return NextResponse.json({ error: 'Ancho no válido' }, { status: 400 });
    }
    variantWidth = width;
  }

  if (isPrivate) {
    // Responde 404 para no revelar si existe
    const user = await getCurrentUser();
    if (!user || !(await canOpenPrivateFile(user, folder, fileName))) return notFound();
  }

  try {
    const data = variantWidth ? await readVariant(folder, fileName, variantWidth) : await readUpload(folder, fileName);
    return new NextResponse(new Uint8Array(data), {
      headers: {
        'Content-Type': variantWidth ? 'image/webp' : contentType,
        'Cache-Control': isPrivate ? 'private, no-store' : 'public, max-age=31536000, immutable',
        // Vercel guarda la foto pública y no vuelve a pedirla a la base en cada visita
        ...(isPrivate ? {} : { 'CDN-Cache-Control': 'public, max-age=31536000' }),
        'X-Content-Type-Options': 'nosniff',
        // Un PDF se descarga en vez de abrirse dentro del sitio
        'Content-Disposition': contentType === 'application/pdf' ? `attachment; filename="${fileName}"` : 'inline',
        'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      },
    });
  } catch {
    return notFound();
  }
}
