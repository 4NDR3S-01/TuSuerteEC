/**
 * Lo que una suspensión quita y lo que no, en un navegador real: contacto con el ganador, suspender, aceptar el premio
 * y dar la cuenta de la devolución con la cuenta suspendida, excluir de un sorteo y compras del equipo.
 *
 *   DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 node tests/e2e/suspension.mjs
 *
 * Requiere la base de PRUEBAS preparada (seed + tests/e2e/create-users.ts) y, en el servidor, DATA_ENCRYPTION_KEY.
 * Con SCREENSHOTS_DIR guarda capturas.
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
  const open = async (email, { password = 'Clave12345', width = 1366, colorScheme = 'light' } = {}) => {
    const page = await (await browser.newContext({ locale: 'es-EC', viewport: { width, height: 860 }, colorScheme })).newPage();
    page.on('pageerror', (error) => errors.push(`${page.url()} → ${error.message.slice(0, 120)}`));
    await page.goto(`${BASE}/iniciar-sesion`);
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(password);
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

  const idOf = async (email) => (await prisma.users.findUniqueOrThrow({ where: { email } })).id;
  const [ana, beto] = [await idOf('ana@test.local'), await idOf('beto@test.local')];
  const method = await prisma.payment_methods.findFirstOrThrow();
  const raffle = (title, status) => prisma.raffles.create({
    data: { title: `${title} ${suffix}`, prize_description: 'Bicicleta de montaña', prize_category: 'sports', status, entry_mode: 'tickets_only', ticket_price: 5, start_date: from(-DAY), end_date: from(DAY), draw_date: from(2 * DAY) },
  });
  const pay = (user_id, raffle_id, status) => prisma.payment_transactions.create({
    data: { user_id, raffle_id, payment_method_id: method.id, transaction_type: 'raffle_ticket', amount: 5, status, receipt_reference: `SUS-${suffix}-${user_id.slice(0, 4)}-${status}` },
  });
  const enter = (user_id, raffle_id, ticket_number, payment) => prisma.raffle_entries.create({ data: { user_id, raffle_id, ticket_number, payment_transaction_id: payment?.id ?? null } });

  const drawn = await raffle('Premio ganado', 'drawn');
  const winning = await enter(ana, drawn.id, '000001');
  const winner = await prisma.winners.create({ data: { raffle_id: drawn.id, entry_id: winning.id, user_id: ana, prize_position: 1, draw_order: 1, claim_deadline: from(5 * DAY) } });
  const live = await raffle('Sorteo abierto', 'active');
  await enter(ana, live.id, '000001');
  await enter(beto, live.id, '000002', await pay(beto, live.id, 'approved'));
  const refund = await prisma.refunds.create({ data: { transaction_id: (await pay(ana, live.id, 'rejected')).id, user_id: ana, raffle_id: live.id, amount: 5, reason: 'Monto distinto.' } });

  // ---------------------------------------------------------------- contacto
  const staff = await open('staff@test.local', { width: 390 });
  await staff.goto(`${BASE}/staff/ganadores?ganador=${winner.id}`);
  const contact = async (choice) => {
    await staff.getByRole('button', { name: 'Registrar contacto' }).click();
    if (choice) await staff.getByRole('radio', { name: new RegExp(choice) }).check();
    await staff.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click();
  };
  await contact(null);
  await staff.getByText('Elige qué pasó.').waitFor();
  await shot(staff, 'contacto');
  await staff.getByRole('radio', { name: /No contestó/ }).check();
  await staff.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click();
  await staff.getByText('Sin respuesta').first().waitFor({ timeout: 15000 });
  await contact('Hablé con la persona');
  await staff.getByText('Esperando respuesta').first().waitFor({ timeout: 15000 });
  await staff.getByText('Ver intentos de contacto').click();
  await shot(staff, 'contacto-historial');
  console.log('✔ el contacto registra qué pasó');

  // ---------------------------------------------------------------- compras del equipo
  await staff.goto(`${BASE}/app/sorteos/${live.id}`);
  await staff.getByText(/no puedes comprar boletos ni planes/).first().waitFor();
  assert((await staff.getByRole('button', { name: 'Continuar al pago' }).count()) === 0, 'El equipo no debe ver la compra');
  await shot(staff, 'equipo-sin-compra');
  console.log('✔ el equipo no compra');

  // ---------------------------------------------------------------- suspender
  const before = await open('ana@test.local', { width: 390 });
  const admin = await open('admin@tusuerte.local', { password: process.env.ADMIN_PASSWORD ?? 'Admin12345' });
  await admin.goto(`${BASE}/administrador/personas/${ana}`);
  await admin.getByRole('button', { name: 'Suspender' }).click();
  await admin.getByLabel('Motivo').selectOption('payment');
  await admin.getByLabel(/Nota interna/).fill('Comprobante dudoso');
  await shot(admin, 'suspender');
  await admin.getByRole('dialog').getByRole('button', { name: 'Suspender' }).click();
  await admin.getByText(/Suspendida el .*Pago en revisión/).waitFor({ timeout: 15000 });
  await before.goto(`${BASE}/app`);
  await before.waitForURL(/iniciar-sesion/, { timeout: 15000 });

  for (const [width, colorScheme] of [[1366, 'light'], [390, 'dark'], [390, 'light']]) {
    const page = await open('ana@test.local', { width, colorScheme });
    await page.waitForURL(/cuenta-suspendida/, { timeout: 15000 });
    await page.getByText('Estamos revisando un pago tuyo.').waitFor();
    assert(!(await page.locator('main').innerText()).includes('dudoso'), 'La nota interna no debe verse');
    await page.getByText(live.title).first().waitFor();
    await shot(page, `suspendida-${width}-${colorScheme}`);
    for (const path of ['/app', '/app/participaciones', `/app/sorteos/${live.id}`, '/iniciar-sesion']) {
      await page.goto(`${BASE}${path}`);
      await page.waitForURL(/cuenta-suspendida/, { timeout: 15000 });
    }
    if (width === 390 && colorScheme === 'light') {
      await page.getByRole('button', { name: 'Aceptar mi premio' }).click();
      await page.getByRole('heading', { name: 'Premio aceptado' }).waitFor({ timeout: 15000 });
      await page.getByLabel('Banco o cooperativa').fill('Banco de prueba');
      await page.getByLabel('Número de cuenta').fill('2201234567');
      await page.getByRole('button', { name: 'Guardar cuenta' }).click();
      await page.getByRole('button', { name: 'Corregir cuenta' }).waitFor({ timeout: 15000 });
      await page.getByRole('main').getByRole('button', { name: 'Cerrar sesión' }).click();
      await page.waitForURL(`${BASE}/`, { timeout: 15000 });
    }
    await page.context().close();
  }
  assert((await prisma.winners.findUniqueOrThrow({ where: { id: winner.id } })).status === 'accepted', 'El premio debe quedar aceptado');
  assert((await prisma.refunds.findUniqueOrThrow({ where: { id: refund.id } })).status === 'ready', 'La devolución debe quedar lista');
  await admin.getByRole('button', { name: 'Reactivar' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Reactivar' }).click();
  await admin.getByRole('button', { name: 'Suspender' }).waitFor({ timeout: 15000 });
  const back = await open('ana@test.local', { width: 390 });
  assert(new URL(back.url()).pathname === '/app', 'Reactivada, entra a su panel');
  console.log('✔ suspendida: conserva premio, boletos y devolución');

  // ---------------------------------------------------------------- excluir
  await admin.goto(`${BASE}/administrador/personas/${beto}`);
  await admin.getByRole('button', { name: 'Excluir de un sorteo' }).click();
  await admin.locator('#person-raffle').selectOption(live.id);
  await admin.getByLabel('Motivo').fill('Usó el comprobante de otra persona');
  await admin.getByRole('radio', { name: /Sí, su dinero llegó/ }).check();
  await shot(admin, 'excluir');
  await admin.getByRole('dialog').getByRole('button', { name: 'Excluir' }).click();
  await admin.getByText('Fuera del sorteo').waitFor({ timeout: 15000 });
  assert((await prisma.refunds.count({ where: { user_id: beto, raffle_id: live.id } })) === 1, 'La exclusión debe crear la devolución');
  const excluded = await open('beto@test.local', { width: 390 });
  await excluded.goto(`${BASE}/app/participaciones`);
  await excluded.getByText('Tus boletos no participan').waitFor();
  await shot(excluded, 'excluida');
  console.log('✔ excluir de un sorteo');

  await browser.close();
  assert(errors.length === 0, `Errores de JavaScript: ${errors.join(' | ')}`);
}

main()
  .then(() => 0)
  .catch((error) => {
    console.error('FALLO:', error.message);
    return 1;
  })
  .then(async (code) => {
    await prisma.$disconnect();
    process.exit(code);
  });
