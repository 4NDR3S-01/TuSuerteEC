/**
 * Base de movimiento del sitio público (src/components/motion) en Chromium, contra un servidor en ejecución.
 *
 *   BASE_URL=http://localhost:3100 CHROMIUM_PATH=/usr/bin/chromium node tests/e2e/motion.mjs
 *
 * Requiere la base de PRUEBAS preparada (seed + tests/e2e/create-users.ts).
 */
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const CONTENT_PAGES = ['/', '/sorteos', '/resultados', '/ayuda', '/sobre-nosotros'];
const PUBLIC_PAGES = [...CONTENT_PAGES, '/iniciar-sesion'];
const PHONE = { width: 390, height: 844 };

function check(condition, message) {
  if (!condition) throw new Error(message);
}

async function login(page, email, password) {
  await page.goto(`${BASE}/iniciar-sesion`);
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/iniciar-sesion'), { timeout: 15000 });
}

const moving = (page) => page.waitForSelector('.site[data-motion="on"]', { state: 'attached', timeout: 10000 });
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Elementos que quedaron fijos o modificados por el movimiento */
const leftovers = (page) => page.evaluate(() => ({
  spacers: document.querySelectorAll('.pin-spacer').length,
  active: document.querySelectorAll('[data-active], [data-current], .reveal-line, .count-shown').length,
  lenis: document.documentElement.classList.contains('lenis'),
}));

/** Direcciones de los archivos JavaScript cargados que contienen GSAP */
function watchGsap(page) {
  const pending = [];
  page.on('response', (response) => {
    if (!new URL(response.url()).pathname.endsWith('.js')) return;
    pending.push(response.text().then((body) => (body.includes('ScrollTrigger') ? response.url() : null)).catch(() => null));
  });
  return async () => (await Promise.all(pending)).filter(Boolean);
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', args: ['--no-sandbox'] });
  const errors = [];
  const newPage = async (options = {}) => {
    const context = await browser.newContext({ locale: 'es-EC', viewport: PHONE, ...options });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(`${page.url()} → ${error.message.slice(0, 120)}`));
    return page;
  };

  // 1. GSAP llega a las páginas públicas y nunca a los paneles
  const visitor = await newPage();
  const publicGsap = watchGsap(visitor);
  await visitor.goto(`${BASE}/ayuda`);
  await moving(visitor);
  check((await publicGsap()).length > 0, 'La página pública debía cargar GSAP: la comprobación de los paneles no sería válida');
  for (const [path, email, password] of [
    ['/administrador', process.env.ADMIN_EMAIL ?? 'admin@tusuerte.local', process.env.ADMIN_PASSWORD ?? 'Admin12345'],
    ['/app', 'ana@test.local', 'Clave12345'],
  ]) {
    const session = await newPage();
    await login(session, email, password);
    // Otra pestaña con la misma sesión: solo cuenta lo que pide el panel
    const panel = await session.context().newPage();
    const panelGsap = watchGsap(panel);
    await panel.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    check(new URL(panel.url()).pathname === path, `No se pudo abrir ${path}: ${panel.url()}`);
    const files = await panelGsap();
    check(files.length === 0, `${path} cargó GSAP: ${files.join(', ')}`);
    await session.context().close();
  }
  console.log('✔ GSAP solo en las páginas públicas');

  // 2. Con movimiento reducido no hay marca ni nada fijo, y el cambio de preferencia se atiende en vivo
  const calm = await newPage({ reducedMotion: 'reduce' });
  const calmGsap = watchGsap(calm);
  for (const path of PUBLIC_PAGES) {
    await calm.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    check(await calm.locator('[data-motion]').count() === 0, `${path} tiene data-motion con movimiento reducido`);
    const still = await calm.evaluate(() => Array.from(document.querySelectorAll('main *')).filter((element) => getComputedStyle(element).position === 'fixed' || element.matches('.pin-spacer, .film-screen, [data-active]') && getComputedStyle(element).position === 'sticky').length);
    check(still === 0, `${path} tiene ${still} elementos fijos con movimiento reducido`);
  }
  check((await calmGsap()).length === 0, 'Se cargó GSAP con movimiento reducido');
  await calm.emulateMedia({ reducedMotion: 'no-preference' });
  await moving(calm);
  await calm.emulateMedia({ reducedMotion: 'reduce' });
  await calm.waitForSelector('[data-motion]', { state: 'detached' });
  const calmed = await leftovers(calm);
  check(calmed.spacers + calmed.active === 0 && !calmed.lenis, `Al pedir menos movimiento quedaron restos: ${JSON.stringify(calmed)}`);
  console.log('✔ movimiento reducido: sin marca, sin elementos fijos y sin librerías');

  // 3. Sin JavaScript todo el texto se ve. Ingresar no entra: su botón está deshabilitado, y atenuado, hasta que carga la página.
  const plain = await newPage({ javaScriptEnabled: false });
  for (const path of CONTENT_PAGES) {
    await plain.goto(`${BASE}${path}`);
    const hidden = await plain.evaluate(() => {
      const texts = Array.from(document.querySelectorAll('main *')).filter((element) => Array.from(element.childNodes).some((node) => node.nodeType === 3 && node.textContent.trim()));
      if (texts.length === 0) return ['sin textos'];
      return texts.filter((element) => {
        for (let node = element; node; node = node.parentElement) if (getComputedStyle(node).opacity !== '1') return true;
        return false;
      }).map((element) => element.textContent.trim().slice(0, 40));
    });
    check(hidden.length === 0, `${path} esconde texto sin JavaScript: ${hidden.join(' | ')}`);
  }
  console.log('✔ sin JavaScript todo el texto tiene opacidad 1');

  // 4. Cinco navegaciones internas no dejan restos
  const walker = await newPage({ viewport: { width: 1366, height: 768 } });
  await walker.goto(BASE);
  await moving(walker);
  await walker.evaluate(() => { window.sameDocument = true; });
  for (const [name, path] of [['Sorteos', '/sorteos'], ['Resultados', '/resultados'], ['Ayuda', '/ayuda'], ['Sorteos', '/sorteos'], ['Ayuda', '/ayuda']]) {
    await walker.mouse.wheel(0, 900);
    await walker.waitForTimeout(150);
    await walker.locator('.site-header nav').getByRole('link', { name, exact: true }).click();
    await walker.waitForURL(`${BASE}${path}`);
    await moving(walker);
    await walker.waitForTimeout(400);
    check(await walker.evaluate(() => window.scrollY) === 0, `${path} no abre desde arriba`);
  }
  check(await walker.evaluate(() => window.sameDocument === true), 'Las navegaciones debían ser internas');
  const after = await leftovers(walker);
  check(after.spacers === 0, `Quedaron ${after.spacers} .pin-spacer huérfanos`);
  console.log('✔ cinco navegaciones internas sin restos');

  // 5. Girar el celular no produce desborde
  for (const path of PUBLIC_PAGES) {
    const phone = await newPage({ hasTouch: true, isMobile: true });
    await phone.goto(`${BASE}${path}`);
    await moving(phone);
    for (const viewport of [{ width: 844, height: 390 }, PHONE]) {
      await phone.setViewportSize(viewport);
      await phone.waitForTimeout(500);
      const extra = await overflow(phone);
      check(extra <= 0, `${path} desborda ${extra} px a ${viewport.width}×${viewport.height}`);
      await phone.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
    }
    await phone.context().close();
  }
  console.log('✔ girar la pantalla no desborda');

  // 6. Si las librerías no llegan, la página queda completa y sin errores
  const [library] = await publicGsap();
  const offline = await newPage();
  const messages = [];
  offline.on('console', (message) => { if (message.type() === 'error' && !message.text().includes('Failed to load resource')) messages.push(message.text()); });
  await offline.route(library, (route) => route.abort());
  await offline.goto(`${BASE}/ayuda`, { waitUntil: 'networkidle' });
  check(await offline.locator('[data-motion]').count() === 0, 'Hay movimiento sin librerías');
  check(messages.length === 0, `Errores en consola: ${messages.join(' | ')}`);
  console.log('✔ sin las librerías la página queda completa');

  await browser.close();
  if (errors.length) throw new Error(`Errores de JavaScript: ${errors.join(' | ')}`);
  console.log('Base de movimiento correcta');
}

main().catch((error) => {
  console.error('FALLO:', error.message);
  process.exit(1);
});
