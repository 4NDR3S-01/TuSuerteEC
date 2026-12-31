/**
 * Panel de administración y de equipo: orden de los pagos, qué falta con cada ganador, personas, metas,
 * cambio de condiciones, reanudar con fechas nuevas y contraseña de nuevo.
 *
 *   DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 node tests/e2e/admin.mjs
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
  const byEmail = (email) => prisma.users.findUniqueOrThrow({ where: { email } });
  const [ana, beto, staffUser] = [await byEmail('ana@test.local'), await byEmail('beto@test.local'), await byEmail('staff@test.local')];
  const method = await prisma.payment_methods.findFirstOrThrow();
  const raffle = (title, data) => prisma.raffles.create({ data: { title: `${title} ${suffix}`, prize_description: 'Premio', prize_category: 'other', status: 'active', entry_mode: 'tickets_only', ticket_price: 2, total_winners: 1, review_hours: 24, start_date: from(-5 * DAY), end_date: from(3 * DAY), draw_date: from(5 * DAY), ...data } });
  const pay = (target, user, status, extra = {}) => prisma.payment_transactions.create({ data: { user_id: user.id, raffle_id: target.id, payment_method_id: method.id, transaction_type: 'raffle_ticket', amount: 6, status, submitted_at: new Date(), receipt_reference: `A-${target.title.split(' ')[0]}-${user.id.slice(0, 4)}-${suffix}`, metadata: { tickets_requested: 3 }, ...extra } });
  const sell = async (target, user, numbers) => {
    const paid = await pay(target, user, 'approved', { received_cents: 600, reviewed_at: new Date(), reviewed_by: staffUser.id });
    await prisma.raffle_entries.createMany({ data: numbers.map((n) => ({ raffle_id: target.id, user_id: user.id, payment_transaction_id: paid.id, entry_source: 'manual_purchase', ticket_number: String(n).padStart(6, '0') })) });
  };

  const [calm, urgent, paused, drawn] = [
    await raffle('Tranquilo', { min_tickets: 10, min_amount_cents: 2000 }), await raffle('Urgente', { status: 'verifying', end_date: from(-23 * HOUR), draw_date: from(DAY) }),
    await raffle('Pausado', { end_date: from(-HOUR), draw_date: from(DAY + HOUR), automation_paused_at: from(-DAY), pause_reason: 'Revisamos un reclamo' }),
    await raffle('Sorteado', { status: 'drawn', total_winners: 3, end_date: from(-3 * DAY), draw_date: from(-DAY) }),
  ];
  await sell(calm, ana, [11, 12, 13]);
  await sell(paused, ana, [21]);
  await pay(calm, beto, 'pending', { submitted_at: from(-2 * DAY) });
  await pay(urgent, beto, 'pending');
  for (const [index, [user, data]] of [[ana, {}], [beto, { contact_attempts: 1 }], [staffUser, {}]].entries()) {
    const entry = await prisma.raffle_entries.create({ data: { raffle_id: drawn.id, user_id: user.id, ticket_number: String(31 + index).padStart(6, '0') } });
    await prisma.winners.create({ data: { raffle_id: drawn.id, user_id: user.id, entry_id: entry.id, prize_position: index + 1, draw_order: index + 1, claim_deadline: from(5 * DAY), ...data } });
  }

  // 1. Equipo
  const staff = await open('staff@test.local', { width: 390 });
  await staff.goto(`${BASE}/staff/pagos`);
  await staff.locator('#contenido li').filter({ hasText: `-${suffix}` }).first().waitFor();
  const listed = await staff.locator('#contenido li').filter({ hasText: `-${suffix}` }).allInnerTexts();
  assert(/Urgente/.test(listed[0]) && /Revisar antes del/.test(listed[0]), 'Primero el pago que puede detener un sorteo');
  await shot(staff, 'equipo-pagos-390');
  await staff.goto(`${BASE}/staff/ganadores`);
  await staff.getByText('Falta avisarle que ganó.').first().waitFor();
  await staff.getByText('Falta hablar con esta persona').first().waitFor();
  const own = staff.locator('#contenido div').filter({ hasText: 'Boleto #000033' }).last();
  assert((await own.getByRole('button').count()) === 0, 'El premio propio no tiene botones');
  await shot(staff, 'equipo-ganadores-390');
  console.log('✔ equipo: pagos por plazo y qué falta con cada ganador');

  // 2. Personas
  const admin = await open('admin@tusuerte.local');
  await admin.goto(`${BASE}/administrador/personas/equipo`);
  assert(admin.url().endsWith('/administrador/personas?estado=equipo'), 'La dirección anterior lleva al filtro');
  assert((await admin.locator('#contenido').getByText('ana@test.local').count()) === 0, 'El filtro de equipo no incluye participantes');
  await admin.getByText('staff@test.local').first().waitFor();
  await shot(admin, 'personas-1366');
  await admin.goto(`${BASE}/administrador/personas/${staffUser.id}`);
  await admin.getByRole('heading', { name: 'Trabajo en el panel' }).waitFor();
  await shot(admin, 'persona-equipo-1366');
  await admin.goto(`${BASE}/administrador/personas/${beto.id}`);
  await admin.getByRole('button', { name: 'Cambiar rol' }).click();
  await admin.getByLabel('Nuevo rol').selectOption('admin');
  await admin.getByLabel('Tu contraseña').fill('Equivocada1');
  await admin.getByRole('dialog').getByRole('button', { name: 'Cambiar rol' }).click();
  await admin.getByText('Esa no es tu contraseña.').waitFor();
  assert((await prisma.profiles.findUniqueOrThrow({ where: { id: beto.id } })).role === 'participant', 'Sin contraseña no se da administración');
  await admin.getByRole('dialog').getByRole('button', { name: 'Volver' }).click();
  await admin.getByRole('button', { name: 'Descartar' }).click();
  console.log('✔ personas: una lista, ficha por rol y contraseña para dar administración');

  // 3. Metas y cambio de condiciones
  await admin.goto(`${BASE}/administrador/sorteos/${calm.id}`);
  await admin.locator('#contenido').getByText('3 de 10', { exact: true }).first().waitFor();
  await admin.locator('#contenido').getByText('se postergaría 7 días').first().waitFor();
  await admin.locator('#contenido').getByText('Sin contar 1 pago en revisión').first().waitFor();
  await shot(admin, 'sorteo-resumen-1366');
  await admin.goto(`${BASE}/administrador/sorteos/${calm.id}/editar`, { waitUntil: 'networkidle' });
  await admin.locator('#rf-min').first().fill('5');
  await admin.getByRole('button', { name: 'Guardar cambios' }).click();
  const dialog = admin.getByRole('dialog', { name: 'Cambiar las condiciones' });
  await dialog.getByText('Avisaremos a 2 personas').waitFor();
  await shot(admin, 'condiciones-1366');
  await dialog.getByRole('button', { name: 'Guardar y avisar' }).click();
  await admin.waitForURL(`${BASE}/administrador/sorteos/${calm.id}`);
  const notice = await prisma.notifications.findFirstOrThrow({ where: { user_id: ana.id, title: 'Cambió un sorteo en el que participas' } });
  assert(notice.message.includes('Bajó la meta') && !/ 5[ .]| 10[ .]/.test(notice.message), `El aviso no revela la meta: ${notice.message}`);
  console.log('✔ metas, resultado si cerrara hoy y aviso del cambio');

  // 4. Reanudar con fechas nuevas
  await admin.goto(`${BASE}/administrador/sorteos/${paused.id}`, { waitUntil: 'networkidle' });
  await admin.getByRole('button', { name: 'Más', exact: true }).click();
  await admin.getByRole('button', { name: 'Reanudar' }).click();
  await admin.getByLabel('Cierra la venta').waitFor();
  assert((await admin.getByLabel('Se sortea').inputValue()) !== '', 'Propone una fecha');
  await shot(admin, 'reanudar-1366');
  await admin.getByRole('dialog').getByRole('button', { name: 'Reanudar' }).click();
  await admin.getByText('Sorteo reanudado.').waitFor();
  assert((await prisma.raffles.findUniqueOrThrow({ where: { id: paused.id } })).end_date > new Date(), 'La venta vuelve a estar abierta');
  console.log('✔ reanudar pide fechas nuevas');

  // 5. Dinero y cuentas de cobro
  await admin.goto(`${BASE}/administrador/dinero/ingresos`);
  await admin.getByText('Entró al banco').first().waitFor();
  await shot(admin, 'ingresos-1366');
  await admin.goto(`${BASE}/administrador/ajustes/cobros`, { waitUntil: 'networkidle' });
  await admin.getByRole('button', { name: 'Desactivar' }).first().click();
  const confirm = admin.getByRole('dialog', { name: /^Desactivar [^<>]+$/ });
  await confirm.getByLabel('Tu contraseña').fill(ADMIN_PASSWORD);
  await shot(admin, 'cobros-confirmar-1366');
  await confirm.getByRole('button', { name: 'Desactivar el método' }).click();
  await admin.getByText('Método desactivado.').waitFor();
  console.log('✔ dinero y contraseña para cambiar dónde se cobra');

  // 6. En celular y oscuro nada se sale
  const phone = await open('admin@tusuerte.local', { width: 390, colorScheme: 'dark' });
  for (const [name, path] of [['hoy', ''], ['personas', '/personas'], ['sorteo', `/sorteos/${calm.id}`], ['ingresos', '/dinero/ingresos'], ['pagos', '/dinero/pagos'], ['ganadores', '/personas/ganadores'], ['editar', `/sorteos/${calm.id}/editar`], ['cobros', '/ajustes/cobros']]) {
    await phone.goto(`${BASE}/administrador${path}`, { waitUntil: 'networkidle' });
    await shot(phone, `admin-${name}-390`);
  }
  console.log('✔ administración en celular');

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
