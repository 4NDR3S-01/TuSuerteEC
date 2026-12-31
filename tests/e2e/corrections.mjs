/**
 * Revisión con el monto recibido (de menos y de más) y «Corregir un pago» en un navegador real.
 *
 *   DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 node tests/e2e/corrections.mjs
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
  const ana = await prisma.users.findUniqueOrThrow({ where: { email: 'ana@test.local' } });
  const method = await prisma.payment_methods.findFirstOrThrow();
  const raffle = await prisma.raffles.create({
    data: { title: `Cámara ${suffix}`, prize_description: 'Cámara', prize_category: 'tech', status: 'active', entry_mode: 'tickets_only', ticket_price: 2, start_date: from(-DAY), end_date: from(3 * DAY), draw_date: from(4 * DAY) },
  });
  const pay = (name) => prisma.payment_transactions.create({
    data: { user_id: ana.id, raffle_id: raffle.id, payment_method_id: method.id, transaction_type: 'raffle_ticket', amount: 10, status: 'pending', receipt_reference: `${name}-${suffix}`, metadata: { tickets_requested: 5 } },
  });
  const [short, exact, rejected] = [await pay('MENOS'), await pay('JUSTO'), await pay('RECHAZO')];
  const row = (id) => prisma.payment_transactions.findUniqueOrThrow({ where: { id }, include: { refunds: true, raffle_entries: { where: { excluded_at: null } } } });
  const content = (page) => page.locator('#contenido');

  // 1. Llega de menos: hay que elegir, y emite lo que alcanza
  const staff = await open('staff@test.local', { width: 390 });
  await staff.goto(`${BASE}/staff/pagos?pago=${short.id}`, { waitUntil: 'networkidle' });
  await staff.getByRole('button', { name: 'Aprobar' }).click();
  await staff.getByLabel('Monto que llegó al banco').fill('6,50');
  await staff.getByRole('button', { name: 'Confirmar aprobación' }).click();
  await content(staff).getByText('Llegó menos: elige qué hacer con ese dinero.').waitFor();
  await shot(staff, 'monto-menos-390');
  await staff.getByRole('radio', { name: /Emitir los 3 boletos que alcanzan/ }).check();
  await staff.getByRole('button', { name: 'Confirmar aprobación' }).click();
  await staff.getByText(/3 boletos emitidos\. Creamos la devolución/).waitFor({ timeout: 15000 });
  const partial = await row(short.id);
  assert(partial.raffle_entries.length === 3 && partial.refunds[0]?.amount === 0.5, 'Debe emitir 3 boletos y devolver $0,50');
  console.log('✔ llega de menos: emite lo cubierto y devuelve el resto');

  // 2. Llega de más
  await staff.goto(`${BASE}/staff/pagos?pago=${exact.id}`, { waitUntil: 'networkidle' });
  await staff.getByRole('button', { name: 'Aprobar' }).click();
  await staff.getByLabel('Monto que llegó al banco').fill('12');
  await content(staff).getByText(/Llegaron .* de más/).waitFor();
  await staff.getByRole('button', { name: 'Confirmar aprobación' }).click();
  await staff.getByText(/5 boletos emitidos\. Creamos la devolución/).waitFor({ timeout: 15000 });
  await staff.goto(`${BASE}/staff/pagos?estado=approved&pago=${exact.id}`, { waitUntil: 'networkidle' });
  await content(staff).getByText('Llegó al banco').first().waitFor();
  assert((await staff.getByRole('button', { name: 'Corregir este pago' }).count()) === 0, 'El equipo no corrige pagos');
  console.log('✔ llega de más: devuelve la diferencia; el equipo no puede corregir');

  // 3. Administración anula la aprobación
  const admin = await open('admin@tusuerte.local', { colorScheme: 'dark' });
  await admin.goto(`${BASE}/administrador/dinero/pagos?estado=approved&pago=${exact.id}`, { waitUntil: 'networkidle' });
  await admin.getByRole('button', { name: 'Corregir este pago' }).click();
  const dialog = admin.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Anular la aprobación' }).click();
  await dialog.getByText('Indica si el dinero llegó a la cuenta.').waitFor();
  await dialog.getByRole('radio', { name: /Sí llegó/ }).check();
  await dialog.getByRole('textbox', { name: /Motivo/ }).fill('Ese depósito era de otra persona');
  await shot(admin, 'corregir-anular-1366-oscuro');
  await dialog.getByRole('button', { name: 'Anular la aprobación' }).click();
  await admin.getByText('Aprobación anulada. Creamos la devolución.').waitFor({ timeout: 15000 });
  const voided = await row(exact.id);
  assert(voided.status === 'rejected' && voided.raffle_entries.length === 0, 'Debe quedar sin boletos en juego');
  assert(voided.refunds.reduce((sum, refund) => sum + refund.amount, 0) === 12, 'Debe devolver los $12 que llegaron');
  await admin.goto(`${BASE}/administrador/dinero/pagos?estado=rejected&pago=${exact.id}`, { waitUntil: 'networkidle' });
  await content(admin).getByText(/Aprobación anulada, por/).waitFor();
  await shot(admin, 'corregido-1366-oscuro');
  console.log('✔ la administración anula una aprobación');

  // 4. Rechazado por error: vuelve a la lista
  await prisma.payment_transactions.update({ where: { id: rejected.id }, data: { status: 'rejected', rejection_reason: 'No llegó', money_received: false, reviewed_at: new Date() } });
  const phone = await open('admin@tusuerte.local', { width: 390 });
  await phone.goto(`${BASE}/administrador/dinero/pagos?estado=rejected&pago=${rejected.id}`, { waitUntil: 'networkidle' });
  await phone.getByRole('button', { name: 'Corregir este pago' }).click();
  await phone.getByRole('dialog').getByRole('textbox', { name: /Motivo/ }).fill('El dinero sí aparece en el banco');
  await shot(phone, 'corregir-reabrir-390');
  await phone.getByRole('dialog').getByRole('button', { name: 'Volver a revisar' }).click();
  await phone.getByText('El pago volvió a la lista por revisar.').waitFor({ timeout: 15000 });
  assert((await row(rejected.id)).status === 'pending', 'Debe volver a revisión');
  console.log('✔ un rechazo equivocado vuelve a revisión');

  // 5. Lo que ve la persona
  const page = await open('ana@test.local', { width: 390 });
  await page.goto(`${BASE}/app/pagos/${short.id}`, { waitUntil: 'networkidle' });
  await content(page).getByText('Lo que nos llegó').first().waitFor();
  await shot(page, 'pago-parcial-persona-390');
  await page.goto(`${BASE}/app/pagos/${exact.id}`, { waitUntil: 'networkidle' });
  await shot(page, 'pago-anulado-persona-390');
  console.log('✔ la persona ve el monto y sus devoluciones');

  await browser.close();
  assert(errors.length === 0, `Errores en el navegador:\n${errors.join('\n')}`);
}

main().then(() => prisma.$disconnect(), async (error) => {
  console.error('✘', error.message);
  await prisma.$disconnect();
  process.exit(1);
});
