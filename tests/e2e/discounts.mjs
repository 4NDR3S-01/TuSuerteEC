/**
 * Descuentos que se suman e «Invita y gana» en un navegador real: compra, plan, registro y administración.
 *
 *   DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 node tests/e2e/discounts.mjs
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
  const ana = await prisma.users.findUniqueOrThrow({ where: { email: 'ana@test.local' } });
  const raffle = await prisma.raffles.create({ data: { title: `Bicicleta ${suffix}`, prize_description: 'Premio', prize_category: 'sports', status: 'active', entry_mode: 'tickets_only', ticket_price: 2, min_tickets: 5, min_amount_cents: 1000, total_winners: 1, start_date: from(-DAY), end_date: from(3 * DAY), draw_date: from(5 * DAY) } });
  for (const [index, days] of [80, 5, 20, 60].entries()) {
    await prisma.discount_codes.create({ data: { code: `REF-E${index}${suffix}`, discount_type: 'percent', value: 10, max_uses: 1, valid_until: from(days * DAY), owner_user_id: ana.id, source: 'referral' } });
  }
  await prisma.discount_codes.create({ data: { code: `MITAD${suffix}`, discount_type: 'percent', value: 50 } });
  await prisma.discount_codes.create({ data: { code: `CINCO${suffix}`, discount_type: 'percent', value: 5 } });

  // 1. Compra: se aplican solos, con tope, y se pueden guardar
  const buyer = await open('ana@test.local', { width: 390 });
  await buyer.goto(`${BASE}/app/sorteos/${raffle.id}/comprar`, { waitUntil: 'networkidle' });
  const total = (text) => buyer.locator('dl').getByText(text, { exact: true }).last().waitFor();
  await buyer.getByRole('button', { name: '10', exact: true }).click();
  await total('$14,00');
  await buyer.getByText('En esta compra se usan 3. Guardas 1 para otra.').waitFor();
  await shot(buyer, 'comprar-descuentos-390');
  await buyer.getByLabel('Cantidad de boletos').fill('20');
  await total('$30,00');
  await buyer.getByText('Llegaste al tope').waitFor();
  await buyer.getByLabel('Usar mis descuentos').uncheck();
  await total('$40,00');
  await buyer.getByLabel('Usar mis descuentos').check();
  await buyer.getByRole('button', { name: '10', exact: true }).click();
  const enterCode = async (code) => {
    await buyer.getByLabel('Código de descuento').fill(code);
    await buyer.getByRole('button', { name: 'Aplicar' }).click();
    await buyer.getByRole('button', { name: 'Quitar código' }).waitFor();
  };
  await enterCode(`CINCO${suffix}`);
  await buyer.getByText('Tus descuentos dan más que este código').waitFor();
  await total('$14,00');
  await buyer.getByRole('button', { name: 'Quitar código' }).click();
  await enterCode(`MITAD${suffix}`);
  await total('$10,00');
  await buyer.getByText('Tu código descuenta más').waitFor();
  await buyer.getByRole('button', { name: 'Quitar código' }).click();
  await buyer.getByRole('button', { name: 'Continuar al pago' }).click();
  await buyer.getByRole('button', { name: 'Continuar al pago' }).waitFor({ state: 'detached' });
  await buyer.getByText('$14,00').first().waitFor();
  const purchase = await prisma.payment_transactions.findFirstOrThrow({ where: { user_id: ana.id, raffle_id: raffle.id }, include: { discount_redemptions: true } });
  assert(purchase.amount === 14 && purchase.discount_redemptions.length === 3, 'El servidor registró el mismo total y tres descuentos');
  console.log('✔ compra con descuentos que se suman');

  // 2. Detalle del pago, «Invita y gana» y plan
  await prisma.payment_transactions.update({ where: { id: purchase.id }, data: { status: 'pending', submitted_at: new Date(), receipt_reference: `D-${suffix}` } });
  await buyer.goto(`${BASE}/app/pagos/${purchase.id}`);
  assert((await buyer.getByText('Descuento: Por invitar a un amigo').count()) === 3, 'El detalle muestra cada descuento');
  await buyer.goto(`${BASE}/app/referidos`, { waitUntil: 'networkidle' });
  await buyer.getByText('Tienes 1 descuento para usar').waitFor();
  assert((await buyer.getByText('En una compra', { exact: true }).count()) === 3, 'Los reservados se distinguen');
  await shot(buyer, 'invita-390');
  const wide = await open('ana@test.local', { colorScheme: 'dark' });
  await wide.goto(`${BASE}/app/referidos`, { waitUntil: 'networkidle' });
  await shot(wide, 'invita-1366-oscuro');
  await wide.goto(`${BASE}/app/planes`, { waitUntil: 'networkidle' });
  await wide.getByRole('button', { name: /^(Suscribirme|Elegir|Pagar)/ }).first().click();
  await wide.getByRole('dialog').getByText('Usar mis descuentos (1)').waitFor();
  await shot(wide, 'plan-descuento-1366-oscuro');
  console.log('✔ detalle, Invita y gana y plan');

  // 3. Quien llega invitado ve su descuento
  const { referral_code: code } = await prisma.profiles.update({ where: { id: ana.id }, data: { referral_code: `ANA${suffix}` } });
  await prisma.app_settings.deleteMany({ where: { key: 'referral_program' } });
  const visitor = await (await browser.newContext({ locale: 'es-EC', viewport: { width: 390, height: 860 } })).newPage();
  await visitor.goto(`${BASE}/registro?ref=${code}`);
  await visitor.getByText('Tienes 10 % de descuento en tu primera compra.').waitFor();
  console.log('✔ la invitación anuncia el descuento');

  // 4. Administración: detalle del pago, simulador y contraseña
  const admin = await open('admin@tusuerte.local');
  await admin.goto(`${BASE}/administrador/dinero/pagos?pago=${purchase.id}`, { waitUntil: 'networkidle' });
  await admin.getByText('Descuento: Por invitar a un amigo').first().waitFor();
  await admin.goto(`${BASE}/administrador/promocion/referidos`, { waitUntil: 'networkidle' });
  const simulator = admin.getByRole('region', { name: 'Simulador' });
  await simulator.getByText('$14,00').waitFor();
  await admin.getByLabel('Tope por compra ($)').fill('4,50');
  await simulator.getByText('$15,50').waitFor();
  await admin.getByLabel('Tu contraseña').fill(ADMIN_PASSWORD);
  await shot(admin, 'programa-1366');
  await admin.getByRole('button', { name: 'Guardar programa' }).click();
  await admin.getByText('Programa guardado.').first().waitFor();
  assert((await prisma.app_settings.findUniqueOrThrow({ where: { key: 'referral_program' } })).value.capCents === 450, 'Guarda el tope');
  const phone = await open('admin@tusuerte.local', { width: 390 });
  await phone.goto(`${BASE}/administrador/promocion/referidos`, { waitUntil: 'networkidle' });
  await shot(phone, 'programa-390');
  console.log('✔ programa, simulador y tope');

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
