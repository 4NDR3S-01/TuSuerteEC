/**
 * Avisos antes de reemplazar o apagar algo: sorteo destacado, plan destacado y barra de aviso, en un navegador real.
 *
 *   BASE_URL=http://localhost:3100 node tests/e2e/guards.mjs
 *
 * Requiere la base de PRUEBAS con el seed. Con SCREENSHOTS_DIR guarda capturas.
 */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const SHOTS = process.env.SCREENSHOTS_DIR ?? null;
const TITLE = `Destacado ${Date.now().toString().slice(-6)}`;
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const inDays = (days) => new Date(Date.now() + days * 86_400_000 - 5 * 3_600_000).toISOString().slice(0, 16);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', args: ['--no-sandbox'] });
try {
  const page = await (await browser.newContext({ locale: 'es-EC', viewport: { width: 390, height: 844 } })).newPage();
  page.setDefaultTimeout(15_000);
  const dialog = page.getByRole('dialog');
  const shot = async (name) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${name}.png` });
  };
  await page.goto(`${BASE}/iniciar-sesion`);
  await page.locator('#email').fill('admin@tusuerte.local');
  await page.locator('#password').fill(process.env.ADMIN_PASSWORD ?? 'Admin12345');
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/iniciar-sesion'));

  await page.goto(`${BASE}/administrador/sorteos/nuevo`);
  const box = page.getByLabel('Mostrar como destacado en la portada');
  await page.locator('#rf-title').fill(TITLE);
  await page.locator('#rf-prize').fill('Un premio de prueba');
  await box.click();
  await dialog.getByText('Ya hay un sorteo destacado').waitFor();
  await shot('destacado-390');
  await dialog.getByRole('button', { name: 'Volver' }).click();
  assert(!(await box.isChecked()), 'Al volver queda sin marcar');
  await box.click();
  await dialog.getByRole('button', { name: 'Reemplazar' }).click();
  await dialog.waitFor({ state: 'detached' });
  assert(await box.isChecked(), 'Al aceptar queda marcado');
  assert(page.url().endsWith('/nuevo') && (await page.locator('#rf-title').isVisible()), 'Aceptar no avanza ni envía el formulario');
  await box.click();
  await box.click();
  assert(await box.isChecked() && (await dialog.count()) === 0, 'Ya aceptado, no vuelve a preguntar');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.locator('#rf-price').fill('2');
  await page.locator('#rf-min').fill('10');
  await page.locator('#rf-min-amount').fill('20');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.locator('#rf-end').fill(inDays(5));
  await page.locator('#rf-draw').fill(inDays(9));
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByText('No tiene fotos').waitFor();
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await page.waitForURL(/sorteos\/[0-9a-f-]{36}$/);
  console.log('✔ el formulario pregunta antes de marcar otro destacado');

  await page.getByRole('button', { name: 'Publicar' }).click();
  await dialog.getByText('Cambiará el destacado de la portada').waitFor();
  await shot('publicar-390');
  await dialog.getByRole('button', { name: 'Publicar' }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.goto(BASE);
  await page.getByRole('heading', { level: 1, name: TITLE }).waitFor();
  console.log('✔ publicar un borrador avisa y cambia la portada');

  await page.goto(`${BASE}/administrador/promocion/planes`);
  await page.getByRole('button', { name: 'Destacar', exact: true }).first().click();
  await dialog.getByText('Ya hay un plan destacado').waitFor();
  await dialog.getByRole('button', { name: 'Reemplazar' }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Desactivar' }).first().click();
  await dialog.getByText('Quienes ya lo tienen lo conservan').waitFor();
  await dialog.getByRole('button', { name: 'Volver' }).click();
  console.log('✔ los planes preguntan antes de reemplazar o desactivar');
} finally {
  await browser.close();
}
