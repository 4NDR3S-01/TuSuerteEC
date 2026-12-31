/**
 * Compra por pasos en un navegador real: queda guardada, se puede salir y volver, cambiar, corregir un rechazo
 * y enviar un comprobante tardío. También la compra de un plan.
 *
 *   DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 node tests/e2e/purchase.mjs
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
const suffix = Date.now().toString().slice(-6);
const DAY = 86_400_000;
const from = (ms) => new Date(Date.now() + ms);
const PNG = (seed) => Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c00000000049454e44ae426082', 'hex'), Buffer.from(`${seed}-${suffix}`)]);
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
    await page.locator('#password').fill('Clave12345');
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
  const sendProof = async (page, reference) => {
    await page.getByLabel('Número de comprobante o transacción').fill(reference);
    await page.locator('input[type=file]').setInputFiles({ name: 'comprobante.png', mimeType: 'image/png', buffer: PNG(reference) });
    await page.getByRole('checkbox', { name: /Confirmo que pagué/ }).check();
    await page.getByRole('button', { name: 'Enviar para verificación' }).click();
  };

  const ana = await prisma.users.findUniqueOrThrow({ where: { email: 'ana@test.local' } });
  const raffle = await prisma.raffles.create({
    data: { title: `Bicicleta ${suffix}`, prize_description: 'Bicicleta de montaña', prize_category: 'sports', status: 'active', entry_mode: 'tickets_only', ticket_price: 5, max_entries_per_user: 6, start_date: from(-DAY), end_date: from(3 * DAY), draw_date: from(4 * DAY) },
  });
  const mine = () => prisma.payment_transactions.findMany({ where: { user_id: ana.id, raffle_id: raffle.id }, orderBy: { created_at: 'asc' } });

  // 1. Al continuar la compra queda guardada; al volver, sigue ahí
  const page = await open('ana@test.local', { width: 390 });
  await page.goto(`${BASE}/app/sorteos/${raffle.id}/comprar`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Agregar un boleto' }).click();
  await shot(page, 'compra-elegir-390');
  await page.getByRole('button', { name: 'Continuar al pago' }).click();
  await page.locator('#contenido').getByRole('heading', { name: /Transfiere/ }).waitFor();
  await shot(page, 'compra-pagar-390');
  assert((await mine()).length === 1, 'La compra debe quedar guardada antes de pagar');
  await page.goto(`${BASE}/app`, { waitUntil: 'networkidle' });
  await page.locator('#contenido').getByText(/Termina tu compra: 2 boletos/).first().waitFor();
  await shot(page, 'compra-pendiente-inicio-390');
  await page.goto(`${BASE}/app/sorteos/${raffle.id}/comprar`, { waitUntil: 'networkidle' });
  await page.locator('#contenido').getByText('Ya tenías esta compra empezada').waitFor();
  console.log('✔ la compra queda guardada y se retoma');

  // 2. Cambiarla suelta la anterior
  await page.getByRole('button', { name: 'Cambiar mi compra' }).click();
  await page.getByRole('button', { name: 'Continuar al pago' }).waitFor();
  assert((await mine())[0].status === 'canceled', 'La compra cambiada debe quedar cancelada');
  await page.getByRole('button', { name: 'Continuar al pago' }).click();
  await page.getByRole('button', { name: 'Ya pagué, subir comprobante' }).click();
  await page.getByRole('button', { name: 'Enviar para verificación' }).click();
  await page.locator('#contenido').getByText('Ingresa el número de comprobante o de transacción.').waitFor();
  await shot(page, 'compra-errores-390');
  await sendProof(page, `COMPRA-${suffix}`);
  await page.locator('#contenido').getByText('Recibimos tu solicitud').waitFor({ timeout: 15000 });
  await shot(page, 'compra-enviada-390');
  console.log('✔ se cambia y se envía el comprobante');

  // 3. Rechazado: se corrige sin comprar de nuevo
  const current = (await mine()).at(-1);
  const staff = await open('staff@test.local');
  await staff.goto(`${BASE}/staff/pagos`, { waitUntil: 'networkidle' });
  await staff.getByRole('link', { name: new RegExp(`COMPRA-${suffix}`) }).click();
  await staff.locator('#contenido').getByText('Cuenta que vio al pagar').first().waitFor();
  await shot(staff, 'revision-1366');
  await prisma.payment_transactions.update({ where: { id: current.id }, data: { status: 'rejected', rejection_reason: 'La foto no se lee', money_received: false } });
  const dark = await open('ana@test.local', { colorScheme: 'dark' });
  await dark.goto(`${BASE}/app/pagos/${current.id}`, { waitUntil: 'networkidle' });
  await dark.locator('#contenido').getByRole('heading', { name: 'Envía el comprobante correcto' }).waitFor();
  await shot(dark, 'corregir-1366-oscuro');
  await sendProof(dark, `CORREGIDO-${suffix}`);
  await dark.locator('#contenido').getByText('Tu pago está en revisión').waitFor({ timeout: 15000 });
  assert((await mine()).at(-1).receipt_reference === `CORREGIDO-${suffix}`, 'Debe guardar la referencia corregida');
  console.log('✔ un rechazo se corrige sin pagar otra vez');

  // 4. Vencida: el comprobante tardío no se pierde
  await dark.goto(`${BASE}/app/sorteos/${raffle.id}/comprar`, { waitUntil: 'networkidle' });
  await dark.getByRole('button', { name: 'Continuar al pago' }).click();
  await dark.locator('#contenido').getByRole('heading', { name: /Transfiere/ }).waitFor();
  await shot(dark, 'compra-pagar-1366-oscuro');
  const late = (await mine()).at(-1);
  await prisma.payment_transactions.update({ where: { id: late.id }, data: { status: 'expired', expires_at: from(-1000) } });
  await prisma.raffles.update({ where: { id: raffle.id }, data: { end_date: from(-1000) } });
  await dark.goto(`${BASE}/app/pagos/${late.id}`, { waitUntil: 'networkidle' });
  await dark.locator('#contenido').getByText('Tu compra venció sin comprobante').first().waitFor();
  await shot(dark, 'vencida-1366-oscuro');
  await sendProof(dark, `TARDE-${suffix}`);
  await dark.locator('#contenido').getByText(/esta compra ya no estaba disponible/).waitFor({ timeout: 15000 });
  assert((await mine()).at(-1).is_late, 'Debe quedar marcada para devolver');
  console.log('✔ un comprobante tardío queda registrado para devolver');

  // 5. Plan
  await page.goto(`${BASE}/app/planes`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Suscribirme' }).first().click();
  await page.getByRole('button', { name: 'Continuar al pago' }).click();
  await page.locator('#contenido').getByRole('heading', { name: /Transfiere/ }).waitFor();
  await shot(page, 'plan-pagar-390');
  await page.goto(`${BASE}/app/planes`, { waitUntil: 'networkidle' });
  await page.locator('#contenido').getByText(/Termina tu compra: el plan/).first().waitFor();
  await shot(page, 'plan-pendiente-390');
  console.log('✔ la compra de un plan también queda guardada');

  await browser.close();
  assert(errors.length === 0, `Errores en el navegador:\n${errors.join('\n')}`);
}

main().then(() => prisma.$disconnect(), async (error) => {
  console.error('✘', error.message);
  await prisma.$disconnect();
  process.exit(1);
});
