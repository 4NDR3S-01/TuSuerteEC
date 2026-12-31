/**
 * Fotos del premio en el formulario del sorteo, en un navegador real: subir varias a la vez (una dañada),
 * reordenar con teclado, escribir los textos, no guardar mientras algo sube, el límite de 8 y el monto en efectivo.
 *
 *   BASE_URL=http://localhost:3100 node tests/e2e/photos.mjs
 *
 * Requiere la base de PRUEBAS preparada (seed + tests/e2e/create-users.ts).
 * Con SCREENSHOTS_DIR guarda capturas del formulario a 390 y 1366 píxeles.
 */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const SHOTS = process.env.SCREENSHOTS_DIR ?? null;
const suffix = Date.now().toString().slice(-6);
const TITLE = `Fotos ${suffix}`;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
const inDays = (days) => new Date(Date.now() + days * 86_400_000 - 5 * 3_600_000).toISOString().slice(0, 16);

const solid = (color) => sharp({ create: { width: 900, height: 900, channels: 4, background: color } }).png().toBuffer();

async function main() {
  const opaque = await sharp({ create: { width: 900, height: 900, channels: 3, background: '#2255aa' } }).png().toBuffer();
  const floating = await solid({ r: 255, g: 122, b: 26, alpha: 0 });
  const broken = opaque.subarray(0, 64);
  const file = (name, buffer) => ({ name, mimeType: 'image/png', buffer });

  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', args: ['--no-sandbox'] });
  const errors = [];
  const context = await browser.newContext({ locale: 'es-EC', viewport: { width: 1366, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (error) => errors.push(`${page.url()} → ${error.message.slice(0, 100)}`));
  const shot = async (name) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
  };

  await page.goto(`${BASE}/iniciar-sesion`);
  await page.locator('#email').fill('admin@tusuerte.local');
  await page.locator('#password').fill(process.env.ADMIN_PASSWORD ?? 'Admin12345');
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/iniciar-sesion'));

  // 1. Tres fotos a la vez, una dañada: las otras dos quedan listas y la dañada dice por qué
  await page.goto(`${BASE}/administrador/sorteos/nuevo`);
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  // La primera elegida (uno.png) termina de subir la última: aun así debe quedar de primera
  await page.route('**/api/upload', async (route) => {
    if (route.request().postDataBuffer()?.toString('latin1').includes('filename="uno.png"')) await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.continue();
  });
  await page.locator('input[type=file]').setInputFiles([file('uno.png', opaque), file('danada.png', broken), file('flota.png', floating)]);
  const failed = page.locator('li', { hasText: 'danada.png' });
  await failed.getByText(/dañada/).waitFor();
  await page.getByText('Foto 2', { exact: true }).waitFor();
  assert((await page.getByText(/^Foto \d$/).count()) === 2, 'Las dos fotos buenas quedan listas');
  assert((await page.locator('[data-photo]').first().textContent()).includes('Se mostrará a pantalla completa'), 'La primera elegida (que terminó última) queda de primera');
  await page.unroute('**/api/upload');
  assert((await page.getByText('Principal', { exact: true }).count()) === 1, 'Solo la primera es la principal');
  assert((await page.getByText('Se mostrará a pantalla completa').count()) === 1 && (await page.getByText('Flotará sobre el color').count()) === 1, 'Cada foto dice cómo se mostrará');
  await shot('formulario-1366');
  await failed.getByRole('button', { name: /Descartar/ }).click();
  assert((await failed.count()) === 0, 'El aviso de la dañada se puede descartar');
  console.log('✔ tres fotos a la vez, una dañada');

  // Una foto más pesada de lo que acepta Vercel (4,5 MB) se reduce antes de enviarla
  const heavy = await sharp({ create: { width: 3200, height: 2400, channels: 3, background: '#808080', noise: { type: 'gaussian', mean: 128, sigma: 30 } } }).jpeg({ quality: 95 }).toBuffer();
  assert(heavy.length > 4_500_000, 'La foto de prueba es pesada');
  const [sent] = await Promise.all([
    page.waitForResponse((response) => response.url().endsWith('/api/upload')),
    page.locator('input[type=file]').setInputFiles([{ name: 'pesada.jpg', mimeType: 'image/jpeg', buffer: heavy }]),
  ]);
  assert(sent.status() === 200, `La foto pesada se sube (${sent.status()})`);
  const weight = Number((await sent.request().allHeaders())['content-length']);
  assert(weight > 0 && weight < 4_500_000, `Se envía reducida (${weight})`);
  await page.getByText('Foto 3', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Quitar: foto 3' }).click();
  await page.getByText('Foto 3', { exact: true }).waitFor({ state: 'detached' });
  console.log('✔ una foto pesada se reduce y se sube');

  // 2. Textos y orden con teclado; el foco sigue a la foto
  // Las fotos terminan de subir en cualquier orden: cada texto se pone según su indicador
  for (const [badge, caption] of [['Se mostrará a pantalla completa', 'Frente'], ['Flotará sobre el color', 'Con transparencia']]) {
    await page.locator('[data-photo]', { hasText: badge }).locator('input').fill(caption);
  }
  await page.getByText('6 de 80').waitFor();
  const captions = () => page.locator('[data-photo] input').evaluateAll((inputs) => inputs.map((input) => input.value));
  const before = await captions();
  const later = page.getByRole('button', { name: 'Mover después: foto 1' });
  await later.focus();
  await page.keyboard.press('Enter');
  assert((await captions()).join('|') === [before[1], before[0]].join('|'), 'Mover después cambia el orden');
  const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  assert(focused === 'Mover después: foto 2' || focused === 'Mover antes: foto 2', `El foco sigue a la foto movida (${focused})`);
  assert((await page.getByRole('status').filter({ hasText: 'movida a la posición 2 de 2' }).count()) === 1, 'El cambio se anuncia');
  assert((await page.locator('[data-photo]').first().getByText('Principal', { exact: true }).count()) === 1 && (await page.getByText('Principal', { exact: true }).count()) === 1, 'La etiqueta Principal sigue a la primera');
  await page.keyboard.press('Enter');
  assert((await captions()).join('|') === before.join('|'), 'Con el foco en la foto movida se puede devolver con el teclado');
  await page.getByRole('button', { name: 'Mover después: foto 1' }).focus();
  await page.keyboard.press('Enter');
  console.log('✔ textos y orden con teclado');

  // 3. Efectivo: aparece el monto y no acepta cero
  await page.locator('#rf-title').fill(TITLE);
  await page.locator('#rf-prize').fill('Dinero en efectivo');
  assert((await page.getByLabel('Monto para cada ganador (USD)').count()) === 0, 'Sin efectivo no hay monto');
  await page.locator('#rf-category').selectOption({ label: 'Efectivo' });
  await page.getByLabel('Monto para cada ganador (USD)').waitFor();
  await page.getByText('Es lo que verá el público en grande. Con varios ganadores, cada uno recibe este monto.').waitFor();
  await page.locator('#rf-cash').fill('0');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByText('Escribe un monto mayor que cero.').waitFor();
  await page.locator('#rf-cash').fill('250');
  await page.getByRole('button', { name: 'Continuar' }).click();
  console.log('✔ monto en efectivo');

  // 4. Guardar como borrador y volver a abrir: mismo orden, textos e indicadores
  await page.locator('#rf-price').fill('2');
  await page.locator('#rf-min').fill('100');
  await page.locator('#rf-min-amount').fill('50');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.locator('#rf-end').fill(inDays(5));
  await page.locator('#rf-draw').fill(inDays(8));
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await page.waitForURL(/\/administrador\/sorteos\/[0-9a-f-]{36}$/);
  const id = page.url().split('/').pop();
  await page.goto(`${BASE}/administrador/sorteos/${id}/editar`);
  await page.locator('[data-photo]').first().waitFor();
  const saved = await page.locator('[data-photo]').evaluateAll((items) => items.map((item) => [item.querySelector('input').value, item.textContent]));
  assert(saved.length === 2, 'Se guardaron dos fotos');
  assert(saved.map(([caption]) => caption).join('|') === [before[1], before[0]].join('|'), `Mismo orden al reabrir (${saved.map(([caption]) => caption)})`);
  assert(saved.every(([caption, text]) => text.includes(caption === 'Frente' ? 'Se mostrará a pantalla completa' : 'Flotará sobre el color')), 'Los indicadores vienen del servidor al reabrir');
  assert((await page.locator('#rf-cash').inputValue()) === '250', 'Se guardó el monto');
  console.log('✔ guardar y reabrir');

  // 5. Mientras algo sube no se guarda: ni con el botón, ni con Enter
  await page.route('**/api/upload', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.continue();
  });
  await page.locator('input[type=file]').setInputFiles([file('lenta.png', opaque)]);
  await page.getByText('No se puede guardar mientras algo sube.').first().waitFor();
  assert(await page.getByRole('button', { name: 'Guardar cambios' }).isDisabled(), 'El botón de guardar está desactivado');
  const saves = [];
  page.on('request', (request) => { if (request.method() === 'POST' && request.headers()['next-action']) saves.push(request.url()); });
  await page.locator('#rf-title').press('Enter');
  await page.waitForTimeout(800);
  assert(saves.length === 0 && page.url().endsWith('/editar'), 'Enter tampoco guarda: no se envió ninguna petición de guardado');
  await page.getByLabel('Texto corto de la foto 1').fill('Cambiado durante la subida');
  await page.getByText('Foto 3', { exact: true }).waitFor();
  assert((await page.getByLabel('Texto corto de la foto 1').inputValue()) === 'Cambiado durante la subida', 'Lo editado durante la subida no se pisa');
  await page.unroute('**/api/upload');
  assert(await page.getByRole('button', { name: 'Guardar cambios' }).isEnabled(), 'Al terminar se puede guardar');
  console.log('✔ no se guarda mientras sube');

  // 6. Hasta 8: sube las que caben y dice cuáles quedaron fuera
  const many = Array.from({ length: 8 }, (_, index) => file(`extra-${index + 1}.png`, opaque));
  await page.locator('input[type=file]').setInputFiles(many);
  await page.getByText(/Solo caben 5 fotos más\. No se subió: extra-6\.png, extra-7\.png, extra-8\.png\./).waitFor();
  await page.getByText('Foto 8', { exact: true }).waitFor();
  await page.getByText('Llegaste al máximo de 8 fotos.').waitFor();
  assert(await page.locator('input[type=file]').isDisabled(), 'Con 8 fotos se desactiva Subir fotos');
  await shot('formulario-8-fotos-1366');
  await page.setViewportSize({ width: 390, height: 844 });
  await shot('formulario-8-fotos-390');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'A 390 px no hay desplazamiento horizontal');
  console.log('✔ máximo de 8 fotos');

  // Quitar: el foco pasa a una foto vecina
  await page.getByRole('button', { name: 'Quitar: foto 8' }).click();
  await page.getByText('Foto 8', { exact: true }).waitFor({ state: 'detached' });
  assert(await page.evaluate(() => Boolean(document.activeElement?.closest('[data-photo]'))), 'Al quitar, el foco queda en una foto');
  await page.setViewportSize({ width: 1366, height: 900 });

  // 7. Cancelar una subida y «Empezar de cero» durante una subida
  await page.goto(`${BASE}/administrador/sorteos/nuevo`);
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await page.route('**/api/upload', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.continue().catch(() => undefined);
  });
  await page.locator('input[type=file]').setInputFiles([file('cancelar.png', opaque)]);
  await page.getByRole('button', { name: 'Cancelar la subida de cancelar.png' }).click();
  await page.getByText('cancelar.png').waitFor({ state: 'detached' });
  await page.locator('#rf-title').fill(`Reinicio ${suffix}`);
  await page.reload();
  await page.getByText('Recuperamos lo que estabas escribiendo').waitFor();
  await page.locator('input[type=file]').setInputFiles([file('reinicio.png', opaque)]);
  await page.getByText('reinicio.png').waitFor();
  await page.getByRole('button', { name: 'Empezar de cero' }).click();
  await page.waitForTimeout(4000);
  assert((await page.locator('[data-photo]').count()) === 0 && (await page.getByText('reinicio.png').count()) === 0, 'Lo que subía al empezar de cero no se agrega al formulario vacío');
  assert((await page.locator('#rf-title').inputValue()) === '', 'El formulario quedó vacío');
  await page.unroute('**/api/upload');
  console.log('✔ cancelar y empezar de cero durante una subida');

  assert(errors.length === 0, `Sin errores en consola: ${errors.join('; ')}`);
  await browser.close();
  console.log('\nFotos del premio: todo en orden');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
