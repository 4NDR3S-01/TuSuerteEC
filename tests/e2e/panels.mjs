/**
 * Recorrido de los paneles en un navegador real: crear un sorteo en cuatro pasos sin perder lo escrito, comprar,
 * resolver el pago desde «Hoy», pausar y reanudar, lo que el staff no debe recibir, teclado y celular.
 *
 *   BASE_URL=http://localhost:3100 node tests/e2e/panels.mjs
 *
 * Requiere la base de PRUEBAS preparada (seed + tests/e2e/create-users.ts).
 */
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c00000000049454e44ae426082', 'hex');
const suffix = Date.now().toString().slice(-6);
const TITLE = `Laptop ${suffix}`;
const COST = '731.45';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
/** Fecha para un campo datetime-local, en hora de Ecuador */
const inDays = (days) => new Date(Date.now() + days * 86_400_000 - 5 * 3_600_000).toISOString().slice(0, 16);

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', args: ['--no-sandbox'] });
  const errors = [];
  const open = async (email, password = 'Clave12345', viewport = { width: 1366, height: 900 }) => {
    const page = await (await browser.newContext({ locale: 'es-EC', viewport })).newPage();
    page.setDefaultTimeout(15_000);
    page.on('pageerror', (error) => errors.push(`${page.url()} → ${error.message.slice(0, 100)}`));
    await page.goto(`${BASE}/iniciar-sesion`);
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(password);
    await page.getByRole('button', { name: 'Ingresar' }).click();
    await page.waitForURL((url) => !url.pathname.startsWith('/iniciar-sesion'));
    return page;
  };
  const [admin, staff, beto] = await Promise.all([
    open('admin@tusuerte.local', process.env.ADMIN_PASSWORD ?? 'Admin12345'),
    open('staff@test.local'),
    open('beto@test.local', undefined, { width: 390, height: 844 }),
  ]);

  // 1. Crear en cuatro pasos
  await admin.goto(`${BASE}/administrador/sorteos`);
  await admin.getByRole('link', { name: 'Nuevo sorteo' }).click();
  await admin.getByRole('button', { name: 'Continuar' }).click();
  assert((await admin.locator('#rf-title').getAttribute('aria-invalid')) === 'true', 'Sin título no se avanza');
  assert(await admin.locator('#rf-title').evaluate((node) => node === document.activeElement), 'El foco va al primer error');
  await admin.locator('#rf-title').fill(TITLE);
  await admin.locator('#rf-prize').fill('Laptop de 14 pulgadas');
  await admin.reload();
  await admin.getByText('Recuperamos lo que estabas escribiendo').waitFor();
  assert((await admin.locator('#rf-title').inputValue()) === TITLE, 'Al recargar no se pierde lo escrito');
  await admin.getByRole('button', { name: 'Continuar' }).click();
  await admin.locator('#rf-price').fill('2');
  await admin.locator('#rf-cost').fill(COST);
  await admin.locator('#rf-min').fill('400');
  await admin.getByRole('button', { name: 'Continuar' }).click();
  await admin.locator('#rf-end').fill(inDays(5));
  await admin.locator('#rf-draw').fill(inDays(8));
  await admin.getByRole('button', { name: 'Continuar' }).click();
  await admin.getByRole('button', { name: 'Publicar', exact: true }).click();
  await admin.waitForURL(/\/administrador\/sorteos\/[0-9a-f-]{36}$/);
  const id = admin.url().split('/').pop();
  await admin.getByText('Se venden boletos.').waitFor();
  await admin.goto(`${BASE}/administrador/sorteos/nuevo`);
  await admin.getByRole('heading', { name: '¿Qué vas a sortear?' }).waitFor();
  await admin.waitForLoadState('networkidle');
  assert((await admin.locator('#rf-title').inputValue()) === '', 'Tras publicar, el borrador no reaparece');
  console.log('✔ crear y publicar en cuatro pasos');

  // 2. Comprar y resolver desde «Hoy»
  await beto.goto(`${BASE}/app/sorteos/${id}`);
  await beto.getByRole('button', { name: 'Continuar al pago' }).click();
  await beto.getByRole('button', { name: 'Ya pagué, subir comprobante' }).click();
  await beto.getByLabel('Número de comprobante o transacción').fill(`PAN-${suffix}`);
  await beto.locator('input[type=file]').setInputFiles({ name: 'c.png', mimeType: 'image/png', buffer: PNG });
  await beto.getByRole('checkbox', { name: /Confirmo que pagué/ }).check();
  await beto.getByRole('button', { name: 'Enviar para verificación' }).click();
  await beto.getByText('Recibimos tu solicitud').waitFor();
  await beto.goto(`${BASE}/app/participaciones`);
  await beto.getByRole('heading', { name: TITLE }).waitFor();
  const bar = beto.getByRole('navigation').filter({ has: beto.getByRole('link', { name: 'Participo' }) });
  assert(await bar.isVisible(), 'En celular hay barra inferior');

  await staff.goto(`${BASE}/staff`);
  await staff.getByRole('link', { name: new RegExp(`Revisar: .*${TITLE}`) }).click();
  await staff.getByRole('link', { name: new RegExp(`PAN-${suffix}`) }).first().click();
  await staff.getByRole('button', { name: 'Aprobar' }).click();
  await staff.getByRole('button', { name: 'Confirmar aprobación' }).click();
  await staff.getByText(/Pago aprobado\./).waitFor();
  await staff.goto(`${BASE}/staff`);
  await staff.getByRole('heading', { name: 'Hoy' }).waitFor();
  assert((await staff.getByRole('link', { name: new RegExp(`Revisar: .*${TITLE}`) }).count()) === 0, 'El pago resuelto sale de la bandeja');
  await beto.reload();
  await beto.locator('main').getByText('Tus boletos (1)').first().waitFor();
  console.log('✔ comprar y resolver el pago desde Hoy');

  // 3. Lo que el staff no debe recibir, ni siquiera dentro del HTML
  for (const view of ['', '?ver=historial', '?ver=devoluciones', '?ver=resumen']) {
    const response = await staff.request.get(`${BASE}/staff/sorteos/${id}${view}`);
    const html = await response.text();
    assert(response.status() === 200 && html.includes(TITLE), `El staff abre la ficha (${view})`);
    assert(!/731[.,]45|prize_cost|min_tickets|minTickets|400 boletos/.test(html), `La ficha del staff no lleva costos ni la meta (${view})`);
  }
  console.log('✔ el staff no recibe costos, meta ni historial');

  // 4. Pausar y reanudar solo con el teclado
  await admin.goto(`${BASE}/administrador/sorteos/${id}`);
  const more = admin.getByRole('button', { name: 'Más', exact: true });
  await more.focus();
  await admin.keyboard.press('Enter');
  const pause = admin.getByRole('button', { name: 'Pausar' });
  await pause.focus();
  await admin.keyboard.press('Enter');
  const dialog = admin.getByRole('dialog');
  await dialog.waitFor();
  await admin.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert(await more.evaluate((node) => node === document.activeElement), 'Al cerrar la ventana el foco vuelve al botón');
  await admin.keyboard.press('Enter');
  await pause.focus();
  await admin.keyboard.press('Enter');
  await admin.locator('#control-reason').fill('Prueba de pausa del recorrido');
  await dialog.getByRole('button', { name: /Pausar/ }).focus();
  await admin.keyboard.press('Enter');
  await admin.getByText(/^En pausa/).first().waitFor();
  await more.click();
  await admin.getByRole('button', { name: 'Reanudar' }).click();
  await dialog.getByRole('button', { name: /Reanudar/ }).click();
  await dialog.waitFor({ state: 'hidden' });
  await admin.getByText(/^En pausa/).first().waitFor({ state: 'hidden' });
  await admin.getByText('Se venden boletos.').waitFor();
  await admin.getByRole('link', { name: 'Historial' }).focus();
  await admin.keyboard.press('Enter');
  await admin.getByText(/reanudó el sorteo/).waitFor();
  console.log('✔ pausar, reanudar e historial con teclado');

  // 5. Editar: lo bloqueado se lee como texto
  await admin.goto(`${BASE}/administrador/sorteos/${id}/editar`);
  assert((await admin.locator('#rf-price').count()) === 0, 'Con participantes el precio no se puede cambiar');
  await admin.locator('#rf-desc').fill('Incluye mochila.');
  await admin.getByRole('button', { name: 'Guardar cambios' }).click();
  await admin.waitForURL(new RegExp(`${id}$`));
  await admin.getByText('Incluye mochila.').waitFor();
  console.log('✔ editar con participantes');

  await admin.goto(`${BASE}/administrador/devoluciones?x=1`);
  assert(admin.url().endsWith('/administrador/dinero/devoluciones?x=1'), 'La dirección antigua lleva a la nueva');

  await browser.close();
  assert(errors.length === 0, `Errores de JavaScript: ${errors.join(' | ')}`);
  console.log('Paneles correctos');
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error('FALLO:', error.message);
    process.exit(1);
  },
);
