/**
 * Saldo prepagado en un navegador real: encenderlo, recargar, comprar al instante, retirar y ajustar.
 *
 *   DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 node tests/e2e/balance.mjs
 *
 * Requiere la base de PRUEBAS preparada (seed + tests/e2e/create-users.ts) y, en el servidor, DATA_ENCRYPTION_KEY. Con SCREENSHOTS_DIR guarda capturas.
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
  const ana = await prisma.users.findUniqueOrThrow({ where: { email: 'ana@test.local' } });
  // Un ajuste lo aprueba otra persona de administración
  await prisma.profiles.update({ where: { id: (await prisma.users.findUniqueOrThrow({ where: { email: 'staff@test.local' } })).id }, data: { role: 'admin' } });
  const raffle = await prisma.raffles.create({ data: { title: `Bicicleta ${suffix}`, prize_description: 'Premio', prize_category: 'sports', status: 'active', entry_mode: 'tickets_only', ticket_price: 2, min_tickets: 5, min_amount_cents: 1000, total_winners: 1, start_date: from(-DAY), end_date: from(3 * DAY), draw_date: from(5 * DAY) } });
  await prisma.payment_methods.updateMany({ data: { type: 'manual_transfer', config: { scopes: ['raffles', 'plans'], currency: 'USD', manual: { bankName: 'Banco Pichincha', accountNumber: '2100000000', requiresProof: false } } } });

  // 1. Apagado: nadie lo ve
  const buyer = await open('ana@test.local', { width: 390 });
  await buyer.goto(`${BASE}/app/sorteos/${raffle.id}/comprar`, { waitUntil: 'networkidle' });
  assert((await buyer.getByText('Mi saldo').count()) === 0, 'Apagado no se ofrece al comprar');
  assert((await buyer.goto(`${BASE}/app/saldo`)).status() === 404, 'Apagado no hay página de saldo');

  // 2. Encender pide consulta legal y contraseña
  const admin = await open('admin@tusuerte.local');
  await admin.goto(`${BASE}/administrador/dinero/saldos`, { waitUntil: 'networkidle' });
  await admin.getByText('El saldo está apagado').waitFor();
  await admin.getByRole('button', { name: 'Ajustes del saldo' }).click();
  await admin.getByLabel('Permitir recargas y compras con saldo').check();
  await admin.getByLabel('Tu contraseña').fill(ADMIN_PASSWORD);
  await admin.getByRole('button', { name: 'Guardar', exact: true }).click();
  await admin.getByText('Confirma que ya hiciste la consulta legal').waitFor();
  await shot(admin, 'saldo-encender-1366');
  await admin.getByLabel('Ya hice la consulta legal').check();
  await admin.getByRole('button', { name: 'Guardar', exact: true }).click();
  await admin.getByText('Ajustes del saldo guardados.').first().waitFor();
  console.log('✔ apagado no se ve; encender pide confirmación');

  // 3. Recarga y aprobación
  await buyer.goto(`${BASE}/app/saldo`, { waitUntil: 'networkidle' });
  await buyer.getByRole('button', { name: '$20' }).click();
  await shot(buyer, 'saldo-recargar-390');
  await buyer.getByRole('button', { name: 'Continuar al pago' }).click();
  await buyer.getByRole('button', { name: 'Ya pagué, subir comprobante' }).click();
  await buyer.getByLabel('Número de comprobante o transacción').fill(`S${suffix}`);
  await buyer.getByLabel(/Confirmo que pagué/).check();
  await buyer.getByRole('button', { name: 'Enviar para verificación' }).click();
  await buyer.getByRole('link', { name: '$20,00 en revisión' }).waitFor();
  await buyer.waitForLoadState('networkidle');
  await buyer.getByText('Recibimos tu solicitud').waitFor({ timeout: 5000 });
  const topup = await prisma.payment_transactions.findFirstOrThrow({ where: { user_id: ana.id, transaction_type: 'balance_topup' } });
  await admin.goto(`${BASE}/administrador/dinero/pagos?pago=${topup.id}`, { waitUntil: 'networkidle' });
  await admin.getByRole('button', { name: 'Aprobar' }).click();
  await admin.getByText('Saldo: $0,00 →').waitFor();
  await shot(admin, 'saldo-revisar-1366');
  await admin.getByRole('button', { name: 'Confirmar aprobación' }).click();
  await admin.getByText('Recarga acreditada').first().waitFor();
  console.log('✔ recarga aprobada');

  // 4. Compra al instante, con un doble toque de por medio
  await buyer.goto(`${BASE}/app/sorteos/${raffle.id}/comprar`, { waitUntil: 'networkidle' });
  await buyer.getByRole('button', { name: '3', exact: true }).click();
  await buyer.getByText('Te quedarán $14,00 de saldo.').waitFor();
  await shot(buyer, 'comprar-con-saldo-390');
  await buyer.getByRole('button', { name: 'Pagar $6,00 con mi saldo' }).dblclick();
  await buyer.getByText('Ya tienes 3 boletos').waitFor();
  await shot(buyer, 'compra-lista-390');
  assert((await prisma.raffle_entries.count({ where: { user_id: ana.id, raffle_id: raffle.id } })) === 3, 'Un solo cobro');
  await buyer.goto(`${BASE}/app/sorteos/${raffle.id}/comprar`, { waitUntil: 'networkidle' });
  await buyer.getByRole('button', { name: '10', exact: true }).click();
  await buyer.getByText('Te faltan $6,00.').waitFor();
  await buyer.getByRole('button', { name: 'Continuar al pago' }).waitFor();
  console.log('✔ compra con saldo');

  // 5. Retiro y movimientos
  await buyer.goto(`${BASE}/app/saldo`, { waitUntil: 'networkidle' });
  await buyer.getByText('Retirar a mi cuenta bancaria').click();
  await buyer.getByLabel('Monto ($)').last().fill('4,50');
  await buyer.getByLabel('Banco o cooperativa').fill('Banco Pichincha');
  await buyer.getByLabel('Número de cuenta').fill('2200123456');
  await buyer.getByRole('button', { name: 'Pedir el retiro' }).click();
  await buyer.getByText('Retiro de $4,50').waitFor();
  await buyer.getByText('$9,50', { exact: true }).first().waitFor();
  await shot(buyer, 'saldo-390');
  const wide = await open('ana@test.local', { colorScheme: 'dark' });
  await wide.goto(`${BASE}/app/saldo`, { waitUntil: 'networkidle' });
  await shot(wide, 'saldo-1366-oscuro');
  console.log('✔ retiro');

  // 6. Ajuste entre dos personas
  await admin.goto(`${BASE}/administrador/personas/${ana.id}`, { waitUntil: 'networkidle' });
  await admin.getByRole('button', { name: 'Pedir un ajuste' }).click();
  await admin.getByLabel('Monto ($)').fill('5');
  await admin.getByLabel('Motivo (lo verá la persona)').fill('Compensación por la demora');
  await admin.getByRole('button', { name: 'Pedir el ajuste' }).click();
  await admin.getByText('Falta que otra persona lo apruebe').first().waitFor();
  await shot(admin, 'persona-saldo-1366');
  await admin.goto(`${BASE}/administrador/dinero/saldos`, { waitUntil: 'networkidle' });
  assert((await admin.getByRole('button', { name: 'Aprobar' }).count()) === 0, 'Quien lo pidió no lo aprueba');
  const second = await open('staff@test.local', { width: 390 });
  await second.goto(`${BASE}/administrador/dinero/saldos`, { waitUntil: 'networkidle' });
  await shot(second, 'saldos-390');
  await second.getByRole('button', { name: 'Aprobar' }).click();
  await second.getByRole('button', { name: 'Aprobar el ajuste' }).click();
  await second.getByText('Ajuste aprobado').first().waitFor();
  assert((await prisma.balance_accounts.findUniqueOrThrow({ where: { user_id: ana.id } })).cents === 1450, 'El ajuste se sumó');
  console.log('✔ ajuste con segunda persona');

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
