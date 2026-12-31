/**
 * Recorrido del sistema automático con servidor, proceso y navegador reales:
 *   (a) compra → aprobación → cierre → sorteo en vivo → plazo vencido → suplente → aceptación → entrega
 *   (b) meta fallida dos veces → postergación → cancelación → cuenta bancaria → devolución pagada
 *
 *   DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 node tests/e2e/automation.mjs
 *
 * Requiere la base de PRUEBAS preparada (seed + tests/e2e/create-users.ts) y, en el servidor, DATA_ENCRYPTION_KEY.
 * Las fechas se acercan modificando la base. El proceso automático se inicia aquí para cada paso, sin SMTP.
 * Con WORKER_MODE=visits (también en el servidor) no se inicia nada: avanza solo con las visitas, como en Vercel. Tarda más.
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const SHOTS = process.env.SCREENSHOTS_DIR ?? null;
if (!/test/.test(new URL(process.env.DATABASE_URL ?? 'postgresql://x/x').pathname)) {
  console.error('DATABASE_URL debe apuntar a una base de pruebas (su nombre debe contener "test").');
  process.exit(1);
}
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c00000000049454e44ae426082', 'hex');
// Un archivo distinto en cada pago: el sistema reconoce los comprobantes repetidos
let receipts = 0;
const newFile = () => ({ name: 'comprobante.png', mimeType: 'image/png', buffer: Buffer.concat([PNG, Buffer.from(`${Date.now()}-${receipts += 1}`)]) });
const prisma = new PrismaClient();
const suffix = Date.now().toString().slice(-6);
const ago = (ms) => new Date(Date.now() - ms);
const HOUR = 3_600_000;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const VISITS = process.env.WORKER_MODE === 'visits';
let worker = null;
function startWorker() {
  if (VISITS) return;
  worker = spawn(process.execPath, ['--conditions=react-server', '--import', 'tsx', 'src/worker/index.ts'], {
    cwd: new URL('../..', import.meta.url),
    env: { ...process.env, SMTP_HOST: '' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}
async function stopWorker() {
  if (!worker) return;
  const code = await new Promise((resolve) => {
    worker.once('exit', resolve);
    worker.kill('SIGTERM');
  });
  worker = null;
  assert(code === 0, `El proceso automático no se detuvo limpiamente (código ${code})`);
}

const raffleStatus = async (id) => (await prisma.raffles.findUniqueOrThrow({ where: { id } })).status;
async function until(check, label, timeout = 30_000) {
  const limit = Date.now() + timeout;
  while (!(await check())) {
    assert(Date.now() < limit, `No ocurrió a tiempo: ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
/** Inicia el proceso, espera un efecto y lo detiene */
async function runWorkerUntil(check, label) {
  if (VISITS) {
    // Como mucho un ciclo por minuto: se sigue visitando hasta que toque
    await until(async () => {
      if (await check()) return true;
      await fetch(`${BASE}/ayuda`);
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return check();
    }, label, 90_000);
    return;
  }
  startWorker();
  await until(check, label);
  await stopWorker();
}

const errors = [];
let step = 0;
async function shot(page, name) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  step += 1;
  await page.screenshot({ path: `${SHOTS}/${String(step).padStart(2, '0')}-${name}.png`, fullPage: true });
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', args: ['--no-sandbox'] });
  const open = async (email, password = 'Clave12345', viewport = { width: 1366, height: 900 }) => {
    const context = await browser.newContext({ locale: 'es-EC', viewport });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(`${page.url()} → ${error.message.slice(0, 100)}`));
    if (email) {
      await page.goto(`${BASE}/iniciar-sesion`);
      await page.locator('#email').fill(email);
      await page.locator('#password').fill(password);
      await page.getByRole('button', { name: 'Ingresar' }).click();
      await page.waitForURL((url) => !url.pathname.startsWith('/iniciar-sesion'), { timeout: 15000 });
    }
    return page;
  };

  const mobile = { width: 390, height: 844 };
  const [ana, beto, staff, admin, visitor] = await Promise.all([
    open('ana@test.local', undefined, mobile),
    open('beto@test.local', undefined, mobile),
    open('staff@test.local'),
    open('admin@tusuerte.local', process.env.ADMIN_PASSWORD ?? 'Admin12345'),
    open(null),
  ]);

  const createRaffle = (title, min_tickets) =>
    prisma.raffles.create({
      data: {
        title, prize_description: 'Bicicleta de montaña', prize_category: 'sports', status: 'active', entry_mode: 'tickets_only', total_winners: 1,
        ticket_price: 2, min_tickets, review_hours: 24, postpone_days: 7, claim_days: 7,
        start_date: ago(HOUR), end_date: ago(-24 * HOUR), draw_date: ago(-50 * HOUR),
      },
    });

  let payments = 0;
  const buy = async (page, raffleId, extra) => {
    payments += 1;
    await page.goto(`${BASE}/app/sorteos/${raffleId}/comprar`);
    for (let i = 0; i < extra; i += 1) await page.getByRole('button', { name: 'Agregar un boleto' }).click();
    await page.getByRole('button', { name: 'Continuar al pago' }).click();
    await page.getByRole('button', { name: 'Ya pagué, subir comprobante' }).click();
    await page.getByLabel('Número de comprobante o transacción').fill(`AUTO-${suffix}-${payments}`);
    await page.locator('input[type=file]').setInputFiles(newFile());
    await page.getByRole('checkbox', { name: /Confirmo que pagué/ }).check();
    await page.getByRole('button', { name: 'Enviar para verificación' }).click();
    await page.getByText('Recibimos tu solicitud').waitFor({ timeout: 15000 });
  };
  const approveAll = async (raffleId) => {
    const pending = await prisma.payment_transactions.findMany({ where: { raffle_id: raffleId, status: 'pending' }, select: { receipt_reference: true } });
    for (const { receipt_reference } of pending) {
      await staff.goto(`${BASE}/staff/pagos`);
      await staff.getByRole('link', { name: new RegExp(receipt_reference) }).click();
      await staff.getByRole('button', { name: 'Aprobar' }).click();
      await staff.getByRole('button', { name: 'Confirmar aprobación' }).click();
      await staff.getByText(/Pago aprobado\./).waitFor({ timeout: 15000 });
    }
  };

  // ------------------------------------------------------------------ (a)
  const a = await createRaffle(`Bicicleta ${suffix}`, 4);
  await buy(ana, a.id, 2);
  await visitor.goto(`${BASE}/sorteos/${a.id}`);
  assert((await visitor.getByRole('progressbar').getAttribute('aria-valuenow')) === '0', 'Un pago en revisión no debe sumar a la meta');
  await approveAll(a.id);
  await visitor.reload();
  assert((await visitor.getByRole('progressbar').getAttribute('aria-valuenow')) === '75', 'La meta debe mostrar 75 %');
  assert(!/\b4 boletos|Boletos participantes/.test(await visitor.locator('main').innerText()), 'La página pública no debe revelar la meta ni la cantidad vendida');
  await shot(visitor, 'publica-meta');
  await buy(beto, a.id, 1);
  console.log('✔ compras y porcentaje público de la meta');

  // El pago de Beto sigue en revisión: el sorteo espera
  await prisma.raffles.update({ where: { id: a.id }, data: { end_date: ago(60_000), draw_date: ago(-5 * HOUR) } });
  await runWorkerUntil(async () => (await raffleStatus(a.id)) === 'verifying', 'pasa a revisión');
  await visitor.reload();
  await visitor.getByText('Verificando los últimos pagos').waitFor();
  await approveAll(a.id);
  await runWorkerUntil(async () => (await raffleStatus(a.id)) === 'closed', 'cierra al completar la revisión');
  console.log('✔ espera la revisión y cierra solo');

  await visitor.goto(`${BASE}/sorteos/${a.id}`);
  await visitor.getByRole('link', { name: /Seguir el sorteo en vivo/ }).click();
  await visitor.waitForURL(/en-vivo/);
  await prisma.raffles.update({ where: { id: a.id }, data: { draw_date: ago(-12_000) } });
  await visitor.reload();
  await visitor.getByRole('timer').waitFor();
  await shot(visitor, 'en-vivo-cuenta');
  startWorker();
  await visitor.getByRole('link', { name: 'Verificar el resultado' }).waitFor({ timeout: 40_000 });
  await stopWorker();
  const { drawn_at, draw_date } = await prisma.raffles.findUniqueOrThrow({ where: { id: a.id } });
  assert(drawn_at >= draw_date && drawn_at - draw_date < 5_000, `El sorteo debe ocurrir a su hora (diferencia ${drawn_at - draw_date} ms)`);
  await shot(visitor, 'en-vivo-resultado');
  console.log('✔ sorteo automático a su hora, visto en vivo');

  const emails = { 'ana@test.local': ana, 'beto@test.local': beto };
  const holder = () => prisma.winners.findFirstOrThrow({ where: { raffle_id: a.id, status: { not: 'forfeited' } }, include: { profiles: { select: { email: true } } } });
  const first = await holder();
  await emails[first.profiles.email].goto(`${BASE}/app`);
  await emails[first.profiles.email].getByRole('button', { name: 'Aceptar mi premio' }).waitFor();
  await shot(emails[first.profiles.email], 'premio-por-aceptar');
  await prisma.winners.update({ where: { id: first.id }, data: { claim_deadline: ago(1000), final_notice_at: ago(24 * 3_600_000), status: 'contacted' } });
  await runWorkerUntil(async () => (await holder()).id !== first.id, 'pasa al suplente');
  const substitute = await holder();
  const winnerPage = emails[substitute.profiles.email];
  await winnerPage.goto(`${BASE}/app`);
  await winnerPage.getByRole('button', { name: 'Aceptar mi premio' }).click();
  await winnerPage.getByRole('heading', { name: 'Premio aceptado' }).waitFor({ timeout: 15000 });
  await staff.goto(`${BASE}/staff/ganadores`);
  await staff.getByRole('link', { name: /Por entregar/ }).click();
  assert((await staff.getByRole('button', { name: 'Descalificar' }).count()) === 0, 'El staff no debe ver la opción de descalificar');
  await shot(staff, 'staff-por-entregar');
  await staff.getByRole('button', { name: 'Marcar entregado' }).first().click();
  await staff.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click();
  await until(async () => (await holder()).status === 'prize_delivered', 'premio entregado');
  await runWorkerUntil(async () => (await raffleStatus(a.id)) === 'completed', 'finaliza el sorteo');
  await visitor.goto(`${BASE}/resultados/${a.id}`);
  await visitor.getByText('No respondió en el plazo').waitFor();
  await visitor.getByRole('button', { name: 'Verificar en mi navegador' }).click();
  await visitor.getByText('Resultado verificado').waitFor({ timeout: 15000 });
  await shot(visitor, 'resultado-con-suplente');
  console.log('✔ suplente, aceptación, entrega y verificación pública');

  // ------------------------------------------------------------------ (b)
  const b = await createRaffle(`Bicicleta cancelada ${suffix}`, 50);
  await buy(ana, b.id, 0);
  await approveAll(b.id);
  await prisma.raffles.update({ where: { id: b.id }, data: { end_date: ago(60_000) } });
  await runWorkerUntil(async () => (await prisma.raffles.findUniqueOrThrow({ where: { id: b.id } })).postponed_count === 1, 'se posterga');
  await visitor.goto(`${BASE}/sorteos/${b.id}`);
  await visitor.getByRole('link', { name: /Comprar boletos/ }).waitFor();
  await shot(visitor, 'publica-postergado');
  await prisma.raffles.update({ where: { id: b.id }, data: { end_date: ago(60_000) } });
  await runWorkerUntil(async () => (await raffleStatus(b.id)) === 'canceled', 'se cancela');
  await visitor.reload();
  await visitor.getByText('Sorteo cancelado').waitFor();
  await shot(visitor, 'publica-cancelado');
  console.log('✔ postergación única y cancelación');

  const payment = await prisma.payment_transactions.findFirstOrThrow({ where: { raffle_id: b.id } });
  await ana.goto(`${BASE}/app/pagos/${payment.id}`);
  await ana.getByLabel('Banco o cooperativa').fill('Banco de prueba');
  await ana.getByLabel('Número de cuenta').fill('2201234567');
  await ana.getByRole('button', { name: 'Guardar cuenta' }).click();
  await ana.getByRole('button', { name: 'Corregir cuenta' }).waitFor({ timeout: 15000 });
  await shot(ana, 'devolucion-cuenta');
  const stored = await prisma.refunds.findFirstOrThrow({ where: { transaction_id: payment.id } });
  assert(!JSON.stringify(stored).includes('2201234567'), 'El número de cuenta debe guardarse cifrado');

  await admin.goto(`${BASE}/administrador/dinero/devoluciones`);
  assert(!(await admin.locator('main').innerText()).includes('2201234567'), 'El número completo no debe mostrarse sin pedirlo');
  const card = admin.locator('div', { hasText: `Bicicleta cancelada ${suffix}` }).filter({ has: admin.getByRole('button', { name: 'Registrar transferencia' }) }).last();
  await card.getByRole('button', { name: 'Ver número' }).click();
  await admin.getByText('2201234567').waitFor({ timeout: 15000 });
  await card.getByRole('button', { name: 'Registrar transferencia' }).click();
  await admin.getByLabel('Referencia de la transferencia').fill(`DEV-${suffix}`);
  await admin.locator('input[type=file]').setInputFiles(newFile());
  await shot(admin, 'admin-devolucion');
  await admin.getByRole('button', { name: 'Confirmar que transferí' }).click();
  await until(async () => (await prisma.refunds.findUniqueOrThrow({ where: { id: stored.id } })).status === 'paid', 'devolución pagada');
  await ana.reload();
  await ana.getByText(`DEV-${suffix}`).waitFor({ timeout: 15000 });
  await shot(ana, 'devolucion-pagada');
  assert((await prisma.audit_logs.count({ where: { entity_id: stored.id } })) >= 2, 'La consulta y el pago de la devolución deben quedar en auditoría');
  console.log('✔ cuenta bancaria cifrada y devolución pagada');

  // Un sorteo cerrado con cuenta regresiva y otro abierto, para la revisión visual
  const live = await createRaffle(`Bicicleta en vivo ${suffix}`, null);
  await buy(beto, live.id, 0);
  await approveAll(live.id);
  await prisma.raffles.update({ where: { id: live.id }, data: { end_date: ago(60_000) } });
  await runWorkerUntil(async () => (await raffleStatus(live.id)) === 'closed', 'cierra el tercer sorteo');
  const available = await createRaffle(`Bicicleta abierta ${suffix}`, 10);

  await browser.close();
  assert(errors.length === 0, `Errores de JavaScript: ${errors.join(' | ')}`);
  console.log('Recorrido automático correcto');
  const { user_id } = payment;
  console.log(`PERSON_ID=${user_id} RAFFLE_ID=${available.id} DRAWN_RAFFLE_ID=${a.id} CANCELED_RAFFLE_ID=${b.id} LIVE_RAFFLE_ID=${live.id} PAYMENT_ID=${payment.id}`);
}

main()
  .then(() => 0)
  .catch((error) => {
    console.error('FALLO:', error.message);
    return 1;
  })
  .then(async (code) => {
    worker?.kill('SIGTERM');
    await prisma.$disconnect();
    process.exit(code);
  });
