/**
 * Editor del sitio en un navegador real: borrador, vista previa, publicar, versiones y las bases de cada sorteo.
 *
 *   DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 node tests/e2e/site-editor.mjs
 *
 * Requiere la base de PRUEBAS preparada (seed + tests/e2e/create-users.ts). Con SCREENSHOTS_DIR guarda capturas.
 */
import { mkdirSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const SHOTS = process.env.SCREENSHOTS_DIR ?? null;
if (!/test/.test(new URL(process.env.DATABASE_URL ?? 'postgresql://x/x').pathname)) {
  console.error('DATABASE_URL debe apuntar a una base de pruebas (su nombre debe contener "test").');
  process.exit(1);
}
const prisma = new PrismaClient();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'Admin12345';
const suffix = Date.now().toString().slice(-6);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const from = (ms) => new Date(Date.now() + ms);
const errors = [];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', args: ['--no-sandbox'] });
  const open = async (email, { width = 1366, colorScheme = 'light' } = {}) => {
    const page = await (await browser.newContext({ locale: 'es-EC', viewport: { width, height: 860 }, colorScheme })).newPage();
    page.on('pageerror', (error) => errors.push(`${page.url()} → ${error.message.slice(0, 120)}`));
    await page.goto(`${BASE}/iniciar-sesion`, { waitUntil: 'networkidle' });
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(email.startsWith('admin@') ? ADMIN_PASSWORD : 'Clave12345');
    await page.getByRole('button', { name: 'Ingresar' }).click();
    await page.waitForURL((url) => !url.pathname.startsWith('/iniciar-sesion'), { timeout: 15000 });
    return page;
  };
  const shot = async (page, name) => {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert(wide <= 0, `${name}: la página es ${wide} px más ancha que la pantalla`);
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
  };
  const raffle = await prisma.raffles.create({ data: { title: `Moto ${suffix}`, prize_description: 'Premio', prize_category: 'vehicle', status: 'active', entry_mode: 'tickets_only', ticket_price: 2, min_tickets: 5, min_amount_cents: 1000, total_winners: 1, review_hours: 30, claim_days: 9, published_at: from(-DAY), start_date: from(-DAY), end_date: from(3 * DAY), draw_date: from(5 * DAY) } });
  const visitor = await (await browser.newContext({ locale: 'es-EC', viewport: { width: 390, height: 860 } })).newPage();
  visitor.on('pageerror', (error) => errors.push(`${visitor.url()} → ${error.message.slice(0, 120)}`));
  const admin = await open('admin@tusuerte.local');

  // 1. Inicio: texto y secciones; guardar no publica
  await admin.goto(`${BASE}/administrador/sitio`, { waitUntil: 'networkidle' });
  await shot(admin, 'sitio-lista-1366');
  await admin.getByRole('link', { name: 'Página de inicio' }).click();
  await admin.getByLabel('Compruébalo', { exact: true }).uncheck();
  await admin.getByRole('button', { name: 'Subir Preguntas' }).click();
  await admin.locator('#site-how_title').fill('Así de simple');
  await admin.getByText('Cambios sin guardar').waitFor();
  // Salir por el menú avisa antes de perderlos
  await admin.getByRole('link', { name: 'Personas' }).first().click();
  await admin.getByRole('heading', { name: 'Tienes cambios sin guardar' }).waitFor();
  await admin.getByRole('button', { name: 'Volver' }).click();
  await admin.getByRole('button', { name: 'Guardar borrador' }).click();
  await admin.getByText('Borrador sin publicar').waitFor();
  await shot(admin, 'sitio-inicio-1366');
  await visitor.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  assert((await visitor.locator('#transparencia').count()) === 1, 'Guardar no debe cambiar el sitio');

  // 2. Vista previa: solo quien administra ve el borrador
  const [preview] = await Promise.all([admin.waitForEvent('popup'), admin.getByRole('button', { name: 'Ver en computadora' }).click()]);
  await preview.getByText('Estás viendo el borrador').waitFor();
  assert((await preview.locator('#transparencia').count()) === 0, 'La vista previa muestra el borrador');
  await preview.getByText('Ver lo publicado').click();
  await preview.locator('#transparencia').waitFor({ state: 'attached' });
  await preview.close();
  await visitor.context().addCookies([{ name: 'vista-borrador', value: '1', url: BASE }]);
  await visitor.reload({ waitUntil: 'networkidle' });
  assert((await visitor.locator('#transparencia').count()) === 1, 'Con la galleta copiada no se ve el borrador');
  assert((await visitor.request.get(`${BASE}/api/sitio/vista-previa?pagina=inicio`)).status() === 403, 'Sin permiso no hay vista previa');
  console.log('✔ borrador y vista previa');

  // 3. Publicar
  await admin.getByRole('button', { name: 'Publicar', exact: true }).click();
  await admin.getByText('Secciones de la portada').waitFor();
  await shot(admin, 'sitio-publicar-1366');
  await admin.getByRole('button', { name: 'Publicar ahora' }).click();
  await admin.getByText('Publicado. Ya se ve en el sitio.').first().waitFor();
  await admin.getByText('Versión 2 · publicada').waitFor();
  await visitor.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  assert((await visitor.locator('#transparencia').count()) === 0, 'La sección quedó oculta');
  assert((await visitor.getByText('Así de simple').count()) > 0, 'El título cambió');
  await shot(visitor, 'inicio-editado-390');
  console.log('✔ inicio publicado');

  // 4. Pregunta nueva
  await admin.goto(`${BASE}/administrador/sitio/ayuda`, { waitUntil: 'networkidle' });
  await admin.getByRole('button', { name: 'Agregar pregunta' }).click();
  await admin.getByLabel('Pregunta', { exact: true }).last().fill('¿Entregan en Loja?');
  await admin.getByRole('button', { name: 'Publicar', exact: true }).click();
  await admin.getByText('Pregunta 11, respuesta: está vacío.').waitFor();
  assert(await admin.getByRole('button', { name: 'Publicar ahora' }).isDisabled(), 'Incompleta no se publica');
  await admin.getByRole('button', { name: 'Volver' }).click();
  await admin.getByLabel('Respuesta', { exact: true }).last().fill('Sí. Tienes {dias_para_aceptar} para aceptar <b>tu premio</b>.');
  await admin.getByRole('button', { name: 'Publicar', exact: true }).click();
  await admin.getByRole('button', { name: 'Publicar ahora' }).click();
  await admin.getByText('Publicado. Ya se ve en el sitio.').first().waitFor();
  await visitor.goto(`${BASE}/ayuda`, { waitUntil: 'networkidle' });
  await visitor.getByText('¿Entregan en Loja?').click();
  await visitor.getByText('Sí. Tienes 7 días para aceptar <b>tu premio</b>.').waitFor();
  console.log('✔ ayuda');

  // 5. Bases: el sorteo abierto conserva las suyas, con sus plazos
  await admin.goto(`${BASE}/administrador/sitio/bases`, { waitUntil: 'networkidle' });
  const body = admin.locator('#legal-body');
  await body.fill(`${await body.inputValue()}\n\n## 11. Regla nueva\nEsto es **nuevo**. Lee los [términos](/terminos).`);
  await admin.getByRole('button', { name: 'Publicar', exact: true }).click();
  await admin.getByText('Los sorteos ya publicados conservan las bases que tenían.').waitFor();
  await admin.getByRole('button', { name: 'Publicar ahora' }).click();
  await admin.getByText('Versión 2 · publicada').waitFor();
  await visitor.goto(`${BASE}/bases`, { waitUntil: 'networkidle' });
  await visitor.getByRole('heading', { name: '11. Regla nueva' }).waitFor();
  await visitor.goto(`${BASE}/sorteos/${raffle.id}`, { waitUntil: 'networkidle' });
  await visitor.getByRole('link', { name: 'bases generales', exact: true }).click();
  await visitor.getByText(`Bases de «Moto ${suffix}»`).waitFor();
  assert((await visitor.getByRole('heading', { name: '11. Regla nueva' }).count()) === 0, 'El sorteo conserva sus bases');
  await visitor.getByText('el plazo previsto es de 30 horas').waitFor();
  await visitor.getByText('tiene 9 días para aceptar').waitFor();
  await shot(visitor, 'bases-sorteo-390');
  await visitor.goto(`${BASE}/bases?version=1`, { waitUntil: 'networkidle' });
  await visitor.getByText('Esta es una versión anterior').waitFor();
  for (const bad of ['version=99', 'version=x', 'sorteo=1']) assert((await visitor.request.get(`${BASE}/bases?${bad}`)).status() === 404, `${bad} da 404`);
  console.log('✔ bases con versiones');

  // 6. Volver atrás, y el editor en el celular
  await admin.getByRole('button', { name: 'Volver a esta versión' }).click();
  await admin.getByRole('button', { name: 'Cargar como borrador' }).click();
  await admin.getByText('Borrador sin publicar').waitFor();
  assert(!(await body.inputValue()).includes('Regla nueva'), 'Se cargó la versión 1');
  const phone = await open('admin@tusuerte.local', { width: 390, colorScheme: 'dark' });
  await phone.goto(`${BASE}/administrador/sitio/bases`, { waitUntil: 'networkidle' });
  await shot(phone, 'editor-bases-390-oscuro');
  await phone.goto(`${BASE}/administrador/sitio/ayuda`, { waitUntil: 'networkidle' });
  await phone.locator('summary').first().click();
  await shot(phone, 'editor-ayuda-390-oscuro');
  console.log('✔ volver atrás');

  assert(errors.length === 0, `Errores de JavaScript: ${errors.join(' | ')}`);
  await browser.close();
}

main()
  .catch((error) => {
    console.error('FALLO:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit();
  });
