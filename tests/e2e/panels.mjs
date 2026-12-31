/**
 * Recorrido de los paneles en un navegador real: crear un sorteo en cuatro pasos sin perder lo escrito, comprar,
 * resolver el pago desde «Hoy», pausar y reanudar, lo que el staff no debe recibir, teclado y celular.
 *
 *   BASE_URL=http://localhost:3100 node tests/e2e/panels.mjs
 *
 * Requiere la base de PRUEBAS preparada (seed + tests/e2e/create-users.ts).
 */
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
// Un archivo distinto en cada corrida: el sistema reconoce los comprobantes repetidos
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c00000000049454e44ae426082', 'hex'), Buffer.from(String(Date.now()))]);
const PRIZE = await sharp({ create: { width: 900, height: 900, channels: 3, background: '#2255aa' } }).png().toBuffer();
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
  await admin.locator('#rf-min-amount').fill('50');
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
  await staff.getByRole('heading', { name: 'Hoy', exact: true }).waitFor();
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

  // 6. Lo que se escribe mientras sube la foto no se pierde, ni siquiera al recargar
  await admin.goto(`${BASE}/administrador/sorteos/nuevo`);
  await admin.route('**/api/upload', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await admin.locator('input[type=file]').setInputFiles({ name: 'p.png', mimeType: 'image/png', buffer: PRIZE });
  await admin.locator('#rf-title').fill(`Con foto ${suffix}`);
  await admin.locator('[data-photo]').first().waitFor();
  assert((await admin.locator('#rf-title').inputValue()) === `Con foto ${suffix}`, 'Al terminar de subir la foto se conserva lo escrito');
  await admin.reload();
  await admin.getByText('Recuperamos lo que estabas escribiendo').waitFor();
  assert((await admin.locator('#rf-title').inputValue()) === `Con foto ${suffix}`, 'Y también al recargar');
  await admin.unroute('**/api/upload');

  // 7. Duplicar guarda su propio borrador y no toca el anterior
  await admin.goto(`${BASE}/administrador/sorteos/nuevo?copiar=${id}`);
  await admin.locator('#rf-title').fill(`Copia ${suffix}`);
  await admin.reload();
  await admin.getByText('Recuperamos lo que estabas escribiendo').waitFor();
  assert((await admin.locator('#rf-title').inputValue()) === `Copia ${suffix}`, 'La copia a medias se recupera');
  await admin.goto(`${BASE}/administrador/sorteos/nuevo`);
  await admin.getByText('Recuperamos lo que estabas escribiendo').waitFor();
  assert((await admin.locator('#rf-title').inputValue()) === `Con foto ${suffix}`, 'El sorteo nuevo a medias sigue ahí');
  await admin.getByRole('button', { name: 'Empezar de cero' }).click();
  console.log('✔ borradores con foto y al duplicar');

  // 8. Sin conexión, el botón se libera y lo dice
  await admin.goto(`${BASE}/administrador/ajustes/negocio`);
  await admin.context().setOffline(true);
  const saveButton = admin.getByRole('button', { name: /Guardar/ }).first();
  await saveButton.click();
  await admin.getByText(/No hay conexión/).first().waitFor();
  assert(await saveButton.isEnabled(), 'El botón vuelve a estar disponible');
  await admin.context().setOffline(false);
  console.log('✔ guardar sin conexión');

  // 9. Sin sesión, el enlace conserva sus filtros; una búsqueda rara no rompe la página
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(`${BASE}/app/participaciones?estado=terminados`);
  assert(new URL(guest.url()).searchParams.get('redirectTo') === '/app/participaciones?estado=terminados', 'El enlace recuerda los filtros');
  for (const path of ['/administrador/personas/participantes', '/administrador/dinero/pagos', '/administrador/sorteos', '/sorteos']) {
    const response = await admin.request.get(`${BASE}${path}?q=%00`);
    assert(response.status() === 200 && !(await response.text()).includes('No se pudo cargar'), `La búsqueda rara no rompe ${path}`);
  }
  console.log('✔ enlaces sin sesión y búsquedas');

  // 10. El menú del celular retiene el foco y lo devuelve
  await staff.setViewportSize({ width: 390, height: 844 });
  await staff.goto(`${BASE}/staff`);
  const moreMenu = staff.getByRole('button', { name: 'Más', exact: true });
  await moreMenu.focus();
  await staff.keyboard.press('Enter');
  await staff.getByRole('dialog', { name: 'Menú' }).waitFor();
  for (let i = 0; i < 25; i += 1) {
    await staff.keyboard.press('Tab');
    assert(await staff.evaluate(() => document.activeElement === document.body || Boolean(document.activeElement?.closest('dialog'))), 'El foco no sale del menú');
  }
  await staff.keyboard.press('Escape');
  assert(await moreMenu.evaluate((node) => node === document.activeElement), 'Al cerrar el menú el foco vuelve a «Más»');
  console.log('✔ menú del celular con teclado');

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
