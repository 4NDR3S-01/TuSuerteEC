'use client';

import { MAX_SEND_BYTES, shrinkForUpload } from './shrink-image';
import type { UploadFolder } from './uploads';

/** El servidor puede cortar un envío muy pesado sin explicar por qué */
const failure = (status: number, error?: string) =>
  new Error(error ?? (status === 413 ? 'El archivo pesa demasiado. Usa uno de menos de 4 MB.' : 'No se pudo subir el archivo'));

/** Sube un archivo al servidor y devuelve la URL pública para guardarla en la base de datos */
export async function uploadFile(file: Blob, folder: UploadFolder, fileName = 'archivo'): Promise<string> {
  const ready = file instanceof File ? await shrinkForUpload(file) : file;
  const formData = new FormData();
  formData.append('file', ready, ready instanceof File ? ready.name : fileName);
  formData.append('folder', folder);

  const response = await fetch('/api/upload', { method: 'POST', body: formData }).catch(() => {
    throw new Error('No hay conexión: la imagen no se subió. Vuelve a intentarlo.');
  });
  const body = (await response.json().catch(() => ({}))) as { url?: string; error?: string };

  if (!response.ok || !body.url) {
    throw failure(response.status, body.error);
  }

  return body.url;
}

/** `transparent` es null si el servidor no lo informó: no se afirma lo que no se sabe */
export type UploadedPhoto = { url: string; transparent: boolean | null };

/** Lee la respuesta de /api/upload. Lanza el error que se le mostrará a la persona. */
export function parseUploadResponse(status: number, text: string): UploadedPhoto {
  let body: { url?: string; transparent?: unknown; error?: string } = {};
  try {
    body = JSON.parse(text);
  } catch {
    // Respuesta sin cuerpo válido: se informa abajo
  }
  if (status >= 200 && status < 300 && body.url) return { url: body.url, transparent: typeof body.transparent === 'boolean' ? body.transparent : null };
  throw failure(status, body.error);
}

/** Sin avance en el envío (conexión lenta o caída) se da por detenida. Es por inactividad, no un total: 10 MB tardan lo que tarden. */
export const STALL_SEND_MS = 30_000;
/** Con todo enviado, el servidor limpia la foto: se le da más margen */
export const STALL_PROCESS_MS = 90_000;

/** Sube una foto y avisa el avance (0 a 1). `fetch` no lo da, por eso se usa XMLHttpRequest. Con `signal` se puede cancelar. */
export function uploadPhoto(file: File, folder: UploadFolder, onProgress: (sent: number) => void, signal?: AbortSignal): Promise<UploadedPhoto> {
  if (file.size > MAX_SEND_BYTES) return shrinkForUpload(file).then((ready) => uploadPhoto(ready, folder, onProgress, signal));
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Subida cancelada.'));
    const formData = new FormData();
    formData.append('file', file, file.name);
    formData.append('folder', folder);

    const request = new XMLHttpRequest();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
    };
    const watch = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        reject(new Error('La subida se detuvo: revisa tu conexión y vuelve a intentarlo.'));
        request.abort();
      }, ms);
    };
    function cancel() {
      reject(new Error('Subida cancelada.'));
      request.abort();
    }

    request.open('POST', '/api/upload');
    request.upload.onprogress = (event) => {
      if (!event.lengthComputable) return watch(STALL_SEND_MS);
      onProgress(event.loaded / event.total);
      watch(event.loaded >= event.total ? STALL_PROCESS_MS : STALL_SEND_MS);
    };
    request.onerror = () => { finish(); reject(new Error('No hay conexión: la imagen no se subió. Vuelve a intentarlo.')); };
    request.onabort = () => { finish(); reject(new Error('Subida cancelada.')); };
    request.onload = () => {
      finish();
      try {
        resolve(parseUploadResponse(request.status, request.responseText));
      } catch (error) {
        reject(error);
      }
    };
    signal?.addEventListener('abort', cancel);
    watch(STALL_SEND_MS);
    request.send(formData);
  });
}
