/**
 * Fotos de premios para las pruebas, dibujadas aquí mismo: no dependen de imágenes ajenas.
 * El auto y el teléfono tienen fondo transparente; la playa es una foto normal, de borde a borde.
 * La playa con grano pesa como una foto real muy detallada: con ella, y con una más ancha, se mide la velocidad.
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const wheel = (x: number) => `
  <circle cx="${x}" cy="690" r="142" fill="#0a0f1e"/>
  <circle cx="${x}" cy="690" r="96" fill="#c9d3ea"/>
  <circle cx="${x}" cy="690" r="82" fill="#1b2440"/>
  ${[0, 60, 120].map((turn) => `<rect x="${x - 88}" y="678" width="176" height="24" rx="12" fill="#dfe6f7" transform="rotate(${turn} ${x} 690)"/>`).join('')}
  <circle cx="${x}" cy="690" r="24" fill="#8b97b8"/>`;

const CAR = `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="860" viewBox="0 0 2000 860">
  <defs>
    <linearGradient id="body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#dfe6f7"/><stop offset="1" stop-color="#93a0c4"/></linearGradient>
    <linearGradient id="glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5b74b8"/><stop offset=".5" stop-color="#17245a"/><stop offset="1" stop-color="#0d1b45"/></linearGradient>
  </defs>
  <path d="M70 640c-14-92 4-158 72-190 92-42 262-62 392-80 122-92 262-206 470-222 236-18 396 58 556 212 146 14 290 40 344 104 34 42 40 118 30 180-4 28-22 44-52 44H130c-34 0-54-16-60-48z" fill="url(#body)"/>
  <path d="M614 372c96-84 204-158 356-172l22 178zM1030 196c186-8 308 46 430 164l-402 18z" fill="url(#glass)"/>
  <path d="M700 340 810 262l60-12-90 116z" fill="#ffffff" opacity=".22"/>
  <path d="M96 520c300-46 1400-52 1820-4" fill="none" stroke="#7685ad" stroke-width="7"/>
  <path d="M1006 392c-14 100-8 200 22 292M596 400c-32 84-28 190 12 284" fill="none" stroke="#7685ad" stroke-width="6"/>
  <rect x="860" y="440" width="96" height="20" rx="10" fill="#7685ad"/><rect x="1300" y="432" width="96" height="20" rx="10" fill="#7685ad"/>
  <path d="M1790 430c60 8 108 28 126 62l-108 6z" fill="#fff3c4"/><path d="M92 486c20-24 60-38 108-44l-20 56z" fill="#e5392f"/>
  <path d="M590 640h820v48H590z" fill="#3c4a75"/>
  <path d="M242 690a176 176 0 0 1 352 0zM1406 690a176 176 0 0 1 352 0z" fill="#0a0f1e"/>
  ${wheel(418)}${wheel(1582)}
</svg>`;

const PHONE = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1800" viewBox="0 0 900 1800">
  <defs>
    <linearGradient id="edge" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e8edfb"/><stop offset=".5" stop-color="#6f7da6"/><stop offset="1" stop-color="#c3cde8"/></linearGradient>
    <linearGradient id="screen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2b4bd8"/><stop offset=".5" stop-color="#7a5cf0"/><stop offset="1" stop-color="#ff9b6a"/></linearGradient>
  </defs>
  <rect x="26" y="26" width="848" height="1748" rx="142" fill="url(#edge)"/>
  <rect x="44" y="44" width="812" height="1712" rx="126" fill="#070b17"/>
  <rect x="72" y="72" width="756" height="1656" rx="102" fill="url(#screen)"/>
  <path d="M72 1180c220-190 420 130 756-120v566a102 102 0 0 1-102 102H174A102 102 0 0 1 72 1626z" fill="#ffffff" opacity=".2"/>
  <path d="M72 1380c260-140 460 90 756-60v306a102 102 0 0 1-102 102H174A102 102 0 0 1 72 1626z" fill="#ffffff" opacity=".24"/>
  <circle cx="450" cy="640" r="150" fill="#ffffff" opacity=".92"/>
  <rect x="330" y="112" width="240" height="62" rx="31" fill="#070b17"/>
</svg>`;

const BEACH = `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1600" viewBox="0 0 2400 1600">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f7fd6"/><stop offset="1" stop-color="#bfe6f7"/></linearGradient>
    <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c5f8f"/><stop offset="1" stop-color="#3cc6c4"/></linearGradient>
  </defs>
  <rect width="2400" height="1600" fill="url(#sky)"/>
  <circle cx="1720" cy="300" r="130" fill="#fff6d6"/>
  <path d="M0 760c260-230 480-250 700-60 160-90 330-70 520 60z" fill="#33586b"/>
  <rect y="750" width="2400" height="850" fill="url(#sea)"/>
  <path d="M0 1240c500-140 900 60 1300-30s760-130 1100-40v430H0z" fill="#ffffff" opacity=".75"/>
  <path d="M0 1290c500-140 900 60 1300-30s760-130 1100-40v380H0z" fill="#f3dcae"/>
  <path d="M1990 1330c-30-260-60-420 10-660l34 8c-50 240-20 400 20 650z" fill="#6b4a2f"/>
  <path d="M2010 680c-170-110-330-70-420 60 150-60 290-50 420-50-190 30-280 140-290 270 90-130 190-210 300-260 0 120 40 220 130 300 0-130-30-220-110-310 130 20 230 80 300 180 0-150-110-260-310-250 100-50 210-50 330-10-100-120-240-130-350 70z" fill="#1f7a55"/>
</svg>`;

/** Dibuja las fotos en `dir` y devuelve dónde quedó cada una */
export async function makePhotos(dir: string): Promise<{ car: string; phone: string; beach: string; grainy: string; wide: string; small: string }> {
  await mkdir(dir, { recursive: true });
  const draw = async (name: string, svg: string) => {
    const file = path.join(dir, name);
    await sharp(Buffer.from(svg)).toFile(file);
    return file;
  };
  const [car, phone, beach] = await Promise.all([draw('auto.png', CAR), draw('telefono.png', PHONE), draw('playa.jpg', BEACH)]);
  const grain = await sharp({ create: { width: 1000, height: 667, channels: 3, background: '#808080', noise: { type: 'gaussian', mean: 128, sigma: 32 } } }).png().toBuffer();
  const withGrain = async (name: string, height: number) => {
    const file = path.join(dir, name);
    await sharp(Buffer.from(BEACH), { density: 90 })
      .resize(3000, height)
      .composite([{ input: await sharp(grain).resize(3000, height).png().toBuffer(), blend: 'overlay' }])
      .jpeg({ quality: 95 })
      .toFile(file);
    return file;
  };
  const small = path.join(dir, 'playa-chica.jpg');
  await sharp(beach).resize(900).toFile(small);
  return { car, phone, beach, small, grainy: await withGrain('playa-con-grano.jpg', 2000), wide: await withGrain('playa-ancha.jpg', 1250) };
}
