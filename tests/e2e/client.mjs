/**
 * Panel del cliente en un navegador real: vacío, con todo a la vez, avisos, compra y menú del celular.
 *
 *   DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 node tests/e2e/client.mjs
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
    await page.locator('#password').fill(email.startsWith('admin@') ? (process.env.ADMIN_PASSWORD ?? 'Admin12345') : 'Clave12345');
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
  const [ana, beto] = await Promise.all(['ana@test.local', 'beto@test.local'].map((email) => prisma.users.findUniqueOrThrow({ where: { email } })));
  const method = await prisma.payment_methods.findFirstOrThrow();
  const long = `Celular ${'x'.repeat(100)}`;
  const raffle = (data) => prisma.raffles.create({ data: { prize_description: 'Premio', prize_category: 'tech', status: 'active', entry_mode: 'tickets_only', ticket_price: 2, start_date: from(-DAY), end_date: from(3 * DAY), draw_date: from(4 * DAY), ...data } });
  const [moto, phone, tv, canceled] = [
    await raffle({ title: `Moto ${suffix}`, min_tickets: 20 }), await raffle({ title: long, draw_date: from(6 * DAY) }),
    await raffle({ title: `Televisor ${suffix}`, status: 'completed', draw_date: from(-2 * DAY), end_date: from(-3 * DAY) }),
    await raffle({ title: `Consola ${suffix}`, status: 'canceled', cancel_reason: 'No llegamos a la meta', draw_date: from(-DAY), end_date: from(-2 * DAY) }),
  ];
  const pay = (target, status, extra = {}) => prisma.payment_transactions.create({
    data: { user_id: ana.id, raffle_id: target.id, payment_method_id: method.id, transaction_type: 'raffle_ticket', amount: 6, status, receipt_reference: `C-${target.id.slice(0, 6)}-${status}-${suffix}`, metadata: { tickets_requested: 3 }, ...extra },
  });
  const entries = (target, paymentId, numbers, extra = {}) => prisma.raffle_entries.createMany({ data: numbers.map((n) => ({ raffle_id: target.id, user_id: ana.id, payment_transaction_id: paymentId, entry_source: 'manual_purchase', ticket_number: String(n).padStart(6, '0'), ...extra })) });
  const content = (page) => page.locator('#contenido');

  // 1. Persona nueva: cada página dice qué hacer
  const empty = await open('beto@test.local', { width: 390 });
  for (const [path, text] of [['/app', 'Tienes todo al día.'], ['/app/boletos', 'No participas en ningún sorteo abierto'], ['/app/pagos', 'Todavía no tienes pagos'], ['/app/avisos', 'Todavía no tienes avisos']]) {
    await prisma.notifications.deleteMany({ where: { user_id: beto.id } });
    await empty.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    await content(empty).getByText(text).first().waitFor();
    await shot(empty, `vacio${path.replaceAll('/', '-')}-390`);
  }
  console.log('✔ persona nueva: ninguna página queda en blanco');

  // 2. Todo a la vez
  const paid = await pay(moto, 'approved', { received_cents: 600 });
  await entries(moto, paid.id, [147, 148, 392]);
  await entries(moto, paid.id, [777], { excluded_at: new Date(), excluded_reason: 'Prueba', voided: true });
  await pay(phone, 'pending');
  await pay(moto, 'rejected', { rejection_reason: 'La foto no se lee', money_received: false, reviewed_at: new Date(), created_at: from(1000) });
  const lost = await pay(tv, 'approved', { received_cents: 600 });
  await entries(tv, lost.id, [5]);
  const refunded = await pay(canceled, 'approved', { received_cents: 600 });
  await prisma.refunds.create({ data: { transaction_id: refunded.id, user_id: ana.id, raffle_id: canceled.id, amount: 6, reason: 'El sorteo se canceló.' } });
  await prisma.notifications.deleteMany({ where: { user_id: ana.id } });
  await prisma.notifications.createMany({ data: [
    { user_id: ana.id, title: 'Pago aprobado', message: `Tus 3 boletos de Moto ${suffix} ya participan.`, action_url: '/app/boletos' },
    { user_id: ana.id, title: 'Recibimos tu comprobante', message: 'Te avisaremos al revisarlo.', action_url: '/app/pagos' },
    { user_id: ana.id, title: 'Te devolvimos dinero', message: 'Ya está en tu cuenta.', read: true },
  ] });

  for (const options of [{ width: 390 }, { width: 1366, colorScheme: 'dark' }]) {
    const page = await open('ana@test.local', options);
    const tag = options.width;
    await page.goto(`${BASE}/app`, { waitUntil: 'networkidle' });
    await content(page).getByText('Tienes 2 cosas por resolver.').waitFor();
    await content(page).getByRole('heading', { name: 'Tu próximo sorteo' }).waitFor();
    const numbers = await content(page).locator('.panel-ticket:visible').allInnerTexts();
    assert(numbers.join() === '0147,0148,0392', `Inicio debe mostrar solo los boletos en juego: ${numbers}`);
    await shot(page, `inicio-${tag}`);
    for (const [path, name, text] of [
      ['/app/boletos', 'boletos', 'Recibirás tus números al aprobar el pago'], ['/app/boletos?estado=terminados', 'terminados', 'Esta vez no ganaste.'],
      ['/app/pagos', 'pagos', 'Movimientos'], ['/app/avisos', 'avisos', 'Por leer'], [`/app/sorteos/${moto.id}`, 'sorteo', 'por boleto'], ['/app/planes', 'plan', 'Plan'], ['/app/referidos', 'invita', 'Tu código'], ['/app/cuenta', 'cuenta', 'Mi cuenta'],
    ]) {
      await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
      await content(page).getByText(text).first().waitFor();
      assert((await content(page).getByText('0777').count()) === 0, `${path} muestra un boleto anulado`);
      await shot(page, `${name}-${tag}`);
    }
    if (tag === 390) {
      await page.goto(`${BASE}/app`, { waitUntil: 'networkidle' });
      await page.getByRole('navigation', { name: 'Secciones principales' }).getByRole('button', { name: 'Más' }).click();
      await page.getByRole('dialog', { name: 'Menú' }).getByRole('link', { name: /Avisos/ }).waitFor();
      await shot(page, 'menu-390');
      await page.keyboard.press('Escape');
    }
    await page.context().close();
  }
  console.log('✔ inicio, boletos, pagos y avisos con todo a la vez');

  // 3. Avisos: leer baja el contador; la dirección vieja sigue sirviendo
  const page = await open('ana@test.local');
  await page.goto(`${BASE}/app/participaciones?estado=terminados`, { waitUntil: 'networkidle' });
  assert(new URL(page.url()).pathname === '/app/boletos' && page.url().includes('estado=terminados'), `Debe llevar a Mis boletos: ${page.url()}`);
  await page.getByRole('link', { name: 'Avisos: 2 sin leer' }).click();
  await content(page).getByRole('button', { name: 'Marcar como leído: Pago aprobado' }).click();
  await page.getByRole('link', { name: 'Avisos: 1 sin leer' }).waitFor();
  await content(page).getByRole('button', { name: 'Marcar todos como leídos' }).click();
  await page.getByText('Marcaste 1 aviso como leído').first().waitFor();
  await page.getByRole('link', { name: 'Avisos', exact: true }).first().waitFor();
  await content(page).getByRole('button', { name: 'Ver: Pago aprobado' }).click();
  await page.waitForURL(/\/app\/boletos/);
  console.log('✔ avisos: se leen y el contador baja');

  // 4. Del sorteo a la compra
  await page.goto(`${BASE}/app/sorteos/${moto.id}`, { waitUntil: 'networkidle' });
  await content(page).getByRole('link', { name: 'Comprar boletos' }).click();
  await page.waitForURL(/\/comprar$/);
  await content(page).getByRole('button', { name: 'Continuar al pago' }).waitFor();
  await shot(page, 'comprar-1366');
  await page.goto(`${BASE}/app/sorteos/${tv.id}/comprar`, { waitUntil: 'networkidle' });
  assert(new URL(page.url()).pathname === `/app/sorteos/${tv.id}`, 'Un sorteo terminado no ofrece comprar');
  console.log('✔ del sorteo a la compra');

  await browser.close();
  assert(errors.length === 0, `Errores en el navegador:\n${errors.join('\n')}`);
}

main().then(() => prisma.$disconnect(), async (error) => {
  console.error('✘', error.message);
  await prisma.$disconnect();
  process.exit(1);
});
