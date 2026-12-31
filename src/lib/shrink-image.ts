/** Lo más que se envía en una subida: Vercel rechaza las solicitudes de más de 4,5 MB */
export const MAX_SEND_BYTES = 4_000_000;

const SIDES = [3000, 2400, 1800];

/** Reduce en el navegador una foto que pesa más de lo que se puede enviar. Lo demás se devuelve igual. */
export async function shrinkForUpload(file: File): Promise<File> {
  if (file.size <= MAX_SEND_BYTES) return file;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('El archivo pesa demasiado: usa uno de hasta 4 MB o una foto en JPG o PNG.');
  }

  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('No se pudo leer la imagen. Puede estar dañada: prueba con otra.');
  });
  try {
    for (const side of SIDES) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const context = canvas.getContext('2d');
      if (!context) break;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      let blob = await toBlob(canvas, 'image/webp');
      if (blob?.type !== 'image/webp') {
        // Safari no crea WebP. JPG no tiene transparencia: el fondo queda blanco, no negro
        context.globalCompositeOperation = 'destination-over';
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        blob = await toBlob(canvas, 'image/jpeg');
      }
      if (blob && blob.size <= MAX_SEND_BYTES) return new File([blob], file.name, { type: blob.type });
    }
  } finally {
    bitmap.close();
  }
  throw new Error('La foto pesa demasiado y no se pudo reducir. Prueba con otra de menos de 4 MB.');
}

const toBlob = (canvas: HTMLCanvasElement, type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
