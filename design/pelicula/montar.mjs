/** Convierte los cuadros de Blender en las imágenes que usa la portada. Uso: node design/pelicula/montar.mjs CARPETA */
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import sharp from 'sharp';

/** El grano de las sombras no se nota pero pesa: donde solo hay sombra se suaviza la transparencia */
async function clean(file) {
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  const soft = await sharp(file).extractChannel(3).blur(5).raw().toBuffer();
  for (let i = 0, k = 0; i < data.length; i += 4, k += 1) {
    if (data[i + 3] < 150 && data[i] + data[i + 1] + data[i + 2] < 24) {
      data[i] = data[i + 1] = data[i + 2] = 0;
      if (Math.abs(soft[k] - data[i + 3]) < 10) data[i + 3] = soft[k] < 4 ? 0 : soft[k];
    }
  }
  return sharp(data, { raw: info });
}

const IN = process.argv[2];
const OUT = new URL('../../public/pelicula/v1/', import.meta.url).pathname;
for (const view of ['pc', 'movil']) {
  const files = readdirSync(`${IN}/${view}`).filter((name) => name.endsWith('.png')).sort();
  rmSync(`${OUT}${view}`, { recursive: true, force: true });
  mkdirSync(`${OUT}${view}`, { recursive: true });
  let bytes = 0;
  for (let start = 0; start < files.length; start += 12) {
    await Promise.all(files.slice(start, start + 12).map(async (name, i) => {
      const target = `${OUT}${view}/${String(start + i).padStart(3, '0')}.webp`;
      await (await clean(`${IN}/${view}/${name}`)).resize(view === 'pc' ? 1280 : 720).webp({ quality: 70, alphaQuality: 88, effort: 4, smartSubsample: true }).toFile(target);
      bytes += statSync(target).size;
    }));
  }
  console.log(view, files.length, 'cuadros', (bytes / 1e6).toFixed(1), 'MB');
}
