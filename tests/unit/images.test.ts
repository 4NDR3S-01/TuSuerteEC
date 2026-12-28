import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { ImageError, processImage } from '../../src/lib/images';
import { IMAGE_WIDTHS, imageSrc, imageSrcSet } from '../../src/lib/image-url';

const solid = (width: number, height: number, background: string | { r: number; g: number; b: number; alpha: number }) => sharp({ create: { width, height, channels: 4, background } });

describe('processImage', () => {
  it('aplica la orientación, reduce a 3000 px y quita EXIF y GPS', async () => {
    const jpeg = await solid(4000, 2000, '#336699')
      .jpeg()
      .withMetadata({ orientation: 6, exif: { IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '0/1 12/1 0/1' } } })
      .toBuffer();
    expect((await sharp(jpeg).metadata()).orientation).toBe(6);

    const result = await processImage(new Uint8Array(jpeg), {});
    expect(result.width).toBe(1500);
    expect(result.height).toBe(3000);
    const meta = await sharp(result.bytes).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.exif).toBeUndefined();
    expect(meta.width).toBe(1500);
  });

  it('PNG con alfa pero opaco no es transparente; con esquinas transparentes sí', async () => {
    const opaque = await solid(900, 900, { r: 10, g: 20, b: 30, alpha: 1 }).png().toBuffer();
    expect((await processImage(new Uint8Array(opaque), {})).transparent).toBe(false);

    // dest-out borra el fondo donde el cuadrito es opaco: las cuatro esquinas quedan transparentes
    const square = await solid(100, 100, '#000').png().toBuffer();
    const corners = await solid(900, 900, { r: 10, g: 20, b: 30, alpha: 1 })
      .composite([[0, 0], [800, 0], [0, 800], [800, 800]].map(([left, top]) => ({ input: square, left, top, blend: 'dest-out' as const })))
      .png()
      .toBuffer();
    expect((await processImage(new Uint8Array(corners), {})).transparent).toBe(true);
  });

  it('rechaza fotos menores al mínimo y acepta las justas', async () => {
    const small = await solid(700, 500, '#fff').jpeg().toBuffer();
    await expect(processImage(new Uint8Array(small), { minSide: 800 })).rejects.toThrow(
      new ImageError('La foto es muy pequeña: usa una de al menos 800 píxeles en su lado mayor.'),
    );
    const ok = await solid(800, 500, '#fff').jpeg().toBuffer();
    expect((await processImage(new Uint8Array(ok), { minSide: 800 })).width).toBe(800);
  });

  it('rechaza bytes dañados', async () => {
    const jpeg = await solid(2000, 2000, '#abc').jpeg().toBuffer();
    const error = await processImage(new Uint8Array(jpeg.subarray(0, 300)), {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ImageError);
    expect((error as Error).message).toBe('No se pudo leer la imagen. Puede estar dañada: prueba con otra.');
  });
});

describe('image-url', () => {
  it('arma la dirección y el srcset', () => {
    expect(imageSrc('/api/files/raffle-prizes/a.webp', 960)).toBe('/api/files/raffle-prizes/a.webp?w=960');
    expect(imageSrcSet('/x.webp')).toBe(IMAGE_WIDTHS.map((w) => `/x.webp?w=${w} ${w}w`).join(', '));
  });
});
