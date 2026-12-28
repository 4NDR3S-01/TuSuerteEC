'use client';

import type { UploadFolder } from './uploads';

/** Sube un archivo al servidor y devuelve la URL pública para guardarla en la base de datos */
export async function uploadFile(file: Blob, folder: UploadFolder, fileName = 'archivo'): Promise<string> {
  const formData = new FormData();
  formData.append('file', file, file instanceof File ? file.name : fileName);
  formData.append('folder', folder);

  const response = await fetch('/api/upload', { method: 'POST', body: formData }).catch(() => {
    throw new Error('No hay conexión: la imagen no se subió. Vuelve a intentarlo.');
  });
  const body = (await response.json().catch(() => ({}))) as { url?: string; error?: string };

  if (!response.ok || !body.url) {
    throw new Error(body.error ?? 'No se pudo subir el archivo');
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
  throw new Error(body.error ?? 'No se pudo subir el archivo');
}

/** Sin avance en el envío (conexión lenta o caída) se da por detenida. Es por inactividad, no un total: 10 MB tardan lo que tarden. */
export const STALL_SEND_MS = 30_000;
/** Con todo enviado, el servidor limpia la foto: se le da más margen */
export const STALL_PROCESS_MS = 90_000;

/** Sube una foto y avisa el avance (0 a 1). `fetch` no lo da, por eso se usa XMLHttpRequest. Con `signal` se puede cancelar. */
export function uploadPhoto(file: File, folder: UploadFolder, onProgress: (sent: number) => void, signal?: AbortSignal): Promise<UploadedPhoto> {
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
