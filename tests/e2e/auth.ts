/**
 * Ingreso, registro en tres pasos y clave, en celular y escritorio (Chromium), contra un servidor en ejecución.
 *
 *   DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 CHROMIUM_PATH=/usr/bin/chromium npx tsx tests/e2e/auth.ts
 *
 * Requiere la base de PRUEBAS preparada (seed + tests/e2e/create-users.ts).
 */
import { PrismaClient } from '@prisma/client';
import { chromium, type Page, type Route } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
if (!/test/.test(new URL(process.env.DATABASE_URL ?? 'postgresql://x/x').pathname)) {
  console.error('DATABASE_URL debe apuntar a una base de pruebas (su nombre debe contener "test").');
  process.exit(1);
}
const VIEWPORTS = [{ width: 390, height: 844 }, { width: 1366, height: 768 }];
const REPEATED_ID = '1710034065'; // Cédula de staff@test.local
const ANA_ID = '0102030405';
const prisma = new PrismaClient();

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** Cédula válida a partir de seis dígitos */
function cedula(suffix: string) {
  const base = `171${suffix}`;
  const sum = [...base].reduce((total, digit, index) => {
    const product = Number(digit) * (index % 2 === 0 ? 2 : 1);
    return total + (product >= 10 ? product - 9 : product);
  }, 0);
  return `${base}${(10 - (sum % 10)) % 10}`;
}

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const focused = (page: Page) => page.evaluate(() => document.activeElement?.id);

/** Espera el paso con el foco puesto en su título, o en `field` */
async function onStep(page: Page, name: string, field = 'reg-step-title') {
  await page.getByRole('heading', { name, exact: true }).waitFor({ timeout: 5000 });
  await page.waitForFunction((id) => document.activeElement?.id === id, field, { timeout: 5000 }).catch(async () => {
    throw new Error(`En «${name}» el foco debía estar en ${field} y está en ${await focused(page)}`);
  });
}

async function noOverflow(page: Page, where: string) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(extra <= 0, `Desborde de ${extra} px en ${where}`);
}

/** El título y el primer campo se ven sin desplazarse */
async function formFirst(page: Page, path: string, field: string) {
  await page.goto(`${BASE}${path}`);
  const { height } = page.viewportSize()!;
  for (const target of [page.locator('main h1'), page.locator(field)]) {
    const box = await target.boundingBox();
    check(box && box.y > 60 && box.y + box.height <= height, `${path}: ${target} queda fuera de la primera pantalla`);
  }
  await noOverflow(page, path);
}

async function login(page: Page, email: string, password: string) {
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await press(page, 'Ingresar');
}

async function fillFirstStep(page: Page, id: string) {
  await page.getByLabel('Nombre completo').fill('Carla Nueva Prueba');
  await page.getByLabel('Cédula').fill(id);
  await page.getByLabel('Celular').fill('0991234567');
}

async function fillSecondStep(page: Page) {
  await page.getByLabel('Ciudad').selectOption({ label: 'Quito' });
  await page.getByLabel('Parroquia').selectOption({ index: 1 });
  await page.getByLabel('Dirección').fill('Av. Amazonas N10');
}

async function main() {
  const raffle = await prisma.raffles.findFirstOrThrow({ where: { status: 'active', entry_mode: { not: 'subscribers_only' } }, orderBy: { created_at: 'asc' } });
  // El código de create-users.ts lleva «@», que el sitio no acepta: se le da a Ana uno válido
  const code = `ANA${Date.now().toString(36).slice(-5)}`.toUpperCase();
  const ana = await prisma.profiles.update({ where: { id_number: ANA_ID }, data: { referral_code: code }, select: { id: true } });
  const raffleUrl = `${BASE}/app/sorteos/${raffle.id}/comprar`;

  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', args: ['--no-sandbox'] });
  const errors: string[] = [];

  for (const [index, viewport] of VIEWPORTS.entries()) {
    const size = `${viewport.width} px`;
    const newPage = async () => {
      // Cada recorrido llega desde otra dirección: el límite de registros es por conexión
      const ip = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${index + 1}`;
      const context = await browser.newContext({ viewport, locale: 'es-EC', extraHTTPHeaders: { 'x-forwarded-for': ip } });
      const page = await context.newPage();
      page.on('pageerror', (error) => errors.push(`${size} ${page.url()} → ${error.message.slice(0, 120)}`));
      return page;
    };

    // 1. El formulario es lo primero en las cuatro páginas
    let page = await newPage();
    await formFirst(page, '/iniciar-sesion', '#email');
    await formFirst(page, '/recuperar', '#recovery-email');
    await formFirst(page, '/registro', '#reg-fullName');
    await page.goto(`${BASE}/restablecer-clave?token=no-existe`);
    await page.getByText('El enlace expiró o ya fue usado', { exact: true }).waitFor();
    await noOverflow(page, '/restablecer-clave');

    // 2. Ingreso incorrecto: avisa y conserva el correo. Correcto: entra a su cuenta.
    await page.goto(`${BASE}/iniciar-sesion`);
    await login(page, 'beto@test.local', 'Equivocada1');
    await page.getByText('Credenciales inválidas. Verifica tu correo y contraseña.').waitFor();
    check((await page.locator('#email').inputValue()) === 'beto@test.local', 'Se perdió el correo tras el error');
    // Sin conexión avisa y deja intentarlo otra vez
    await page.route('**/api/auth/**', (route: Route) => route.abort());
    await login(page, 'beto@test.local', 'Clave12345');
    await page.getByText('No pudimos conectar. Revisa tu internet y vuelve a intentarlo.').waitFor({ timeout: 5000 });
    await page.unroute('**/api/auth/**');
    await login(page, 'beto@test.local', 'Clave12345');
    await page.waitForURL(`${BASE}/app`, { timeout: 15000 });
    await page.goto(`${BASE}/iniciar-sesion`);
    check(page.url() === `${BASE}/app`, 'Con la sesión abierta, el ingreso debía llevar a la cuenta');
    await page.context().close();
    console.log(`✔ ${size}: ingreso correcto e incorrecto`);

    // 3. Al venir de un sorteo se vuelve a ese sorteo
    page = await newPage();
    await page.goto(raffleUrl);
    check(new URL(page.url()).pathname === '/iniciar-sesion', 'Sin sesión, el sorteo debía pedir el ingreso');
    await login(page, 'beto@test.local', 'Clave12345');
    await page.waitForURL(raffleUrl, { timeout: 15000 });
    await page.context().close();
    console.log(`✔ ${size}: destino conservado al venir de un sorteo`);

    // 4. Registro solo con el teclado, invitado por Ana y viniendo de un sorteo
    page = await newPage();
    const suffix = String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
    const email = `teclado${suffix}@test.local`;
    await page.goto(`${BASE}/?ref=${code}`);
    await page.goto(raffleUrl);
    await page.getByRole('link', { name: 'Regístrate' }).click();
    await page.waitForURL(/\/registro/);
    await page.getByText(code).waitFor();
    const keys = page.keyboard;
    const tabTo = async (id: string) => {
      for (let tries = 0; tries < 12 && (await focused(page)) !== id; tries += 1) await keys.press('Tab');
      check((await focused(page)) === id, `Con Tab no se llega a ${id}`);
    };
    await page.locator('#reg-fullName').focus();
    await keys.press('Enter');
    await onStep(page, 'Paso 1 de 3 Tus datos', 'reg-fullName');
    await page.getByText('Escribe tu nombre y apellido, como en tu cédula.').waitFor();
    check(!(await page.getByText('Selecciona tu ciudad.').isVisible()), '«Continuar» revisó otro paso');
    await keys.type('Carla Nueva Prueba');
    await tabTo('reg-idNumber');
    await keys.type(cedula(suffix));
    await tabTo('reg-phone');
    await keys.type('991234567');
    await keys.press('Enter');
    await onStep(page, 'Paso 2 de 3 Dónde vives');
    await noOverflow(page, 'el paso 2');
    await tabTo('reg-cityId');
    await keys.type('Quito');
    await tabTo('reg-parishId');
    await keys.press('ArrowDown');
    await tabTo('reg-address');
    await keys.type('Av. Amazonas N10');
    await keys.press('Enter');
    await onStep(page, 'Paso 3 de 3 Tu acceso');
    await noOverflow(page, 'el paso 3');
    await tabTo('reg-email');
    await keys.type(email);
    await tabTo('reg-password');
    await keys.type('Segura123');
    await tabTo('reg-confirmPassword');
    await keys.type('Segura123');
    await tabTo('reg-acceptTerms');
    await keys.press('Space');
    await keys.press('Enter');
    await page.waitForURL(raffleUrl, { timeout: 20000 });
    const created = await prisma.profiles.findFirstOrThrow({ where: { email }, select: { referred_by: true, id_number: true, phone_number: true, address: true, cities: { select: { name: true } } } });
    check(created.referred_by === ana.id, 'Se perdió el código de invitación');
    check(created.id_number === cedula(suffix) && created.phone_number === '+593991234567' && created.address === 'Av. Amazonas N10' && created.cities?.name === 'Quito', `Datos guardados distintos: ${JSON.stringify(created)}`);
    // Los pasos no quedan en el historial
    await page.goBack();
    check(!page.url().includes('/registro') || (await page.locator('#reg-step-title').count()) === 0, '«Atrás» volvió al registro ya terminado');
    await page.context().close();
    console.log(`✔ ${size}: registro completo con teclado, con su invitación y su destino`);

    // 5. Volver, con el botón y con «Atrás», no pierde nada
    page = await newPage();
    await page.goto(`${BASE}/ayuda`);
    await page.goto(`${BASE}/registro`);
    const otherSuffix = String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
    await fillFirstStep(page, cedula(otherSuffix));
    await press(page, 'Continuar');
    await onStep(page, 'Paso 2 de 3 Dónde vives');
    await fillSecondStep(page);
    await press(page, 'Continuar');
    await onStep(page, 'Paso 3 de 3 Tu acceso');
    await page.locator('#reg-email').fill('atras@test.local');
    await page.locator('#reg-password').fill('Segura123');
    await press(page, 'Volver');
    await onStep(page, 'Paso 2 de 3 Dónde vives');
    check((await page.locator('#reg-address').inputValue()) === 'Av. Amazonas N10' && (await page.locator('#reg-parishId').inputValue()) !== '', 'Se perdió el paso 2');
    await page.goBack();
    await onStep(page, 'Paso 1 de 3 Tus datos');
    check((await page.locator('#reg-idNumber').inputValue()) === cedula(otherSuffix) && (await page.locator('#reg-phone').inputValue()) === '991234567', 'Se perdió el paso 1');
    await page.goForward();
    await onStep(page, 'Paso 2 de 3 Dónde vives');
    await press(page, 'Continuar');
    await onStep(page, 'Paso 3 de 3 Tu acceso');
    check((await page.locator('#reg-email').inputValue()) === 'atras@test.local' && (await page.locator('#reg-password').inputValue()) === 'Segura123', 'Se perdió el paso 3');
    // Dos toques seguidos en «Volver» no sacan de la página
    await press(page, 'Volver');
    await onStep(page, 'Paso 2 de 3 Dónde vives');
    await page.getByRole('button', { name: 'Volver', exact: true }).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
    await onStep(page, 'Paso 1 de 3 Tus datos');
    await page.waitForTimeout(300);
    check(page.url() === `${BASE}/registro` && (await page.locator('#reg-idNumber').inputValue()) === cedula(otherSuffix), 'Dos «Volver» seguidos perdieron lo escrito');
    await press(page, 'Continuar');
    await onStep(page, 'Paso 2 de 3 Dónde vives');
    // Al recargar empieza de nuevo en el primer paso, y «Atrás» sale del registro
    await page.reload();
    await page.getByRole('heading', { name: 'Paso 1 de 3 Tus datos' }).waitFor();
    await page.waitForFunction(() => window.history.state?.registerStep === 0);
    await page.goBack();
    await page.waitForURL(`${BASE}/ayuda`);
    await page.context().close();
    console.log(`✔ ${size}: volver sin perder datos`);

    // Si las ciudades no cargan, se piden otra vez sin perder lo escrito
    page = await newPage();
    let failing = true;
    await page.route('**/registro', (route: Route) => (failing && route.request().method() === 'POST' && route.request().postData() === '[]' ? route.abort() : route.continue()));
    await page.goto(`${BASE}/registro`);
    await fillFirstStep(page, cedula(otherSuffix));
    await press(page, 'Continuar');
    await onStep(page, 'Paso 2 de 3 Dónde vives');
    await page.getByLabel('Dirección').fill('Av. Amazonas N10');
    failing = false;
    await page.getByRole('button', { name: 'Cargar las ciudades' }).click({ timeout: 5000 });
    await page.getByLabel('Ciudad').selectOption({ label: 'Quito' });
    check((await page.locator('#reg-address').inputValue()) === 'Av. Amazonas N10' && !(await page.getByRole('button', { name: 'Cargar las ciudades' }).isVisible()), 'Al cargar las ciudades se perdió lo escrito o quedó el aviso');
    await page.context().close();
    console.log(`✔ ${size}: ciudades que fallan y se recuperan`);

    // 6. Cédula repetida que solo descubre el servidor: lleva al paso 1 y a su campo
    page = await newPage();
    await page.route('**/registro', (route: Route) => (route.request().method() === 'POST' && route.request().postData() === JSON.stringify([REPEATED_ID]) ? route.abort() : route.continue()));
    await page.goto(`${BASE}/registro`);
    await fillFirstStep(page, REPEATED_ID);
    await press(page, 'Continuar');
    await onStep(page, 'Paso 2 de 3 Dónde vives');
    await fillSecondStep(page);
    await press(page, 'Continuar');
    await onStep(page, 'Paso 3 de 3 Tu acceso');
    await page.locator('#reg-email').fill(`repetida${suffix}@test.local`);
    await page.locator('#reg-password').fill('Segura123');
    await page.locator('#reg-confirmPassword').fill('Segura123');
    await page.locator('#reg-acceptTerms').check();
    await press(page, 'Crear cuenta');
    await onStep(page, 'Paso 1 de 3 Tus datos', 'reg-idNumber');
    await page.getByText('Esta cédula ya está registrada en el sistema. Si ya tienes una cuenta, inicia sesión.').waitFor();
    await noOverflow(page, 'el paso 1 con error');
    await page.context().close();
    console.log(`✔ ${size}: cédula repetida lleva al paso 1`);
  }

  await browser.close();
  check(errors.length === 0, `Errores de JavaScript: ${errors.join(' | ')}`);
  console.log('Ingreso y registro correctos');
}

main()
  .catch((error) => {
    console.error('FALLO:', error.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect())
  .then(() => process.exit());
