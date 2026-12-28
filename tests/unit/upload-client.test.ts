import { describe, expect, it } from 'vitest';
import { parseUploadResponse } from '../../src/lib/upload-client';

describe('parseUploadResponse', () => {
  it('lee la transparencia cuando el servidor la informa', () => {
    expect(parseUploadResponse(200, '{"url":"/a","transparent":true}')).toEqual({ url: '/a', transparent: true });
    expect(parseUploadResponse(200, '{"url":"/a","transparent":false}')).toEqual({ url: '/a', transparent: false });
  });

  it('si no la informa queda desconocida, no falsa', () => {
    expect(parseUploadResponse(200, '{"url":"/a"}')).toEqual({ url: '/a', transparent: null });
  });

  it('da el error del servidor o uno general', () => {
    expect(() => parseUploadResponse(400, '{"error":"Muy pequeña"}')).toThrow('Muy pequeña');
    expect(() => parseUploadResponse(502, '<html>')).toThrow('No se pudo subir el archivo');
  });
});
