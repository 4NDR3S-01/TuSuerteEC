import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decryptText, encryptText, encryptionReady } from '../../src/lib/refunds/crypto';

beforeEach(() => vi.stubEnv('DATA_ENCRYPTION_KEY', randomBytes(32).toString('base64')));
afterEach(() => vi.unstubAllEnvs());

describe('cifrado de cuentas bancarias', () => {
  it('devuelve el texto original y nunca lo guarda legible', () => {
    const encrypted = encryptText('2200123456');
    expect(encrypted).toMatch(/^v1:[^:]+:[^:]+:[^:]+$/);
    expect(encrypted).not.toContain('2200123456');
    expect(decryptText(encrypted)).toBe('2200123456');
  });

  it('cifrar dos veces lo mismo da resultados distintos', () => {
    expect(encryptText('2200123456')).not.toBe(encryptText('2200123456'));
  });

  it('rechaza un dato alterado, cifrado con otra clave o con otro formato', () => {
    const [version, iv, tag, data] = encryptText('2200123456').split(':');
    const altered = Buffer.from(data, 'base64');
    altered[0] ^= 1;
    expect(() => decryptText([version, iv, tag, altered.toString('base64')].join(':'))).toThrow();
    expect(() => decryptText([version, iv, Buffer.from(tag, 'base64').subarray(0, 4).toString('base64'), data].join(':'))).toThrow();
    expect(() => decryptText('2200123456')).toThrow();
    vi.stubEnv('DATA_ENCRYPTION_KEY', randomBytes(32).toString('base64'));
    expect(() => decryptText([version, iv, tag, data].join(':'))).toThrow();
  });

  it('sin una clave de 32 bytes explica qué falta', () => {
    for (const key of ['', 'corta', randomBytes(16).toString('base64')]) {
      vi.stubEnv('DATA_ENCRYPTION_KEY', key);
      expect(encryptionReady()).toBe(false);
      expect(() => encryptText('1')).toThrow(/DATA_ENCRYPTION_KEY/);
    }
  });
});
