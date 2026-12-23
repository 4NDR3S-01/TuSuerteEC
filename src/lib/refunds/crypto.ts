import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const TAG_BYTES = 16;

function loadKey(): Buffer {
  const key = Buffer.from(process.env.DATA_ENCRYPTION_KEY ?? '', 'base64');
  if (key.length !== 32) {
    throw new Error('Falta DATA_ENCRYPTION_KEY: debe ser una clave de 32 bytes en base64 (openssl rand -base64 32).');
  }
  return key;
}

export function encryptionReady(): boolean {
  try {
    loadKey();
    return true;
  } catch {
    return false;
  }
}

/** Cifra un dato sensible. Formato: `v1:iv:etiqueta:datos`, en base64. */
export function encryptText(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, loadKey(), iv, { authTagLength: TAG_BYTES });
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', ...[iv, cipher.getAuthTag(), data].map((part) => part.toString('base64'))].join(':');
}

/** Descifra y comprueba que el dato no fue alterado */
export function decryptText(value: string): string {
  const [version, iv, tag, data] = value.split(':');
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Dato cifrado con formato desconocido.');
  const decipher = createDecipheriv(ALGORITHM, loadKey(), Buffer.from(iv, 'base64'), { authTagLength: TAG_BYTES });
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}
