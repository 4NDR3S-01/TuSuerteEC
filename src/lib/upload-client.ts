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

export type UploadedPhoto = { url: string; transparent: boolean };

/** Sube una foto y avisa el avance (0 a 1) de lo enviado. `fetch` no lo da, por eso se usa XMLHttpRequest. */
export function uploadPhoto(file: File, folder: UploadFolder, onProgress: (sent: number) => void): Promise<UploadedPhoto> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('file', file, file.name);
    formData.append('folder', folder);

    const request = new XMLHttpRequest();
    request.open('POST', '/api/upload');
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    request.onerror = () => reject(new Error('No hay conexión: la imagen no se subió. Vuelve a intentarlo.'));
    request.onload = () => {
      let body: { url?: string; transparent?: boolean; error?: string } = {};
      try {
        body = JSON.parse(request.responseText);
      } catch {
        // Respuesta sin cuerpo válido: se informa abajo
      }
      if (request.status >= 200 && request.status < 300 && body.url) resolve({ url: body.url, transparent: body.transparent === true });
      else reject(new Error(body.error ?? 'No se pudo subir el archivo'));
    };
    request.send(formData);
  });
}
