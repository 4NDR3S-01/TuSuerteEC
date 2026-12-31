/**
 * Base de movimiento del sitio público (src/components/motion) en Chromium, contra un servidor en ejecución.
 * Los tramos fijos, las filas y las fotos se prueban con escenas que la prueba agrega a una página real
 * antes de dejar llegar las librerías; el sitio no publica ninguna página de prueba.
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
  screens: document.querySelectorAll('main [style*="--screens"]').length,
  lenis: document.documentElement.classList.contains('lenis'),
}));

/** Textos de la página que no se ven porque ellos o un contenedor son transparentes */
const hiddenTexts = (page) => page.evaluate(() => {
  const texts = Array.from(document.querySelectorAll('main *')).filter((element) => Array.from(element.childNodes).some((node) => node.nodeType === 3 && node.textContent.trim()));
  if (texts.length === 0) return ['sin textos'];
  return texts.filter((element) => {
    for (let node = element; node; node = node.parentElement) if (getComputedStyle(node).opacity !== '1') return true;
    return false;
  }).map((element) => element.textContent.trim().slice(0, 40));
});

/** Cuenta cuántos ScrollTrigger y cuántos Lenis siguen vivos (cada uno escucha una vez «scrollend» en la ventana) */
const countLenis = () => {
  const { addEventListener, removeEventListener } = window;
  window.lenisCount = 0;
  window.addEventListener = function add(type, ...rest) { if (type === 'scrollend') window.lenisCount += 1; return addEventListener.call(this, type, ...rest); };
  window.removeEventListener = function remove(type, ...rest) { if (type === 'scrollend') window.lenisCount -= 1; return removeEventListener.call(this, type, ...rest); };
};
const live = (page) => page.evaluate(() => {
  let load;
  window.webpackChunk_N_E.push([[Symbol('prueba')], {}, (require) => { load = require; }]);
  const id = Object.keys(load.m).find((key) => load.m[key].toString().includes('clearScrollMemory'));
  const ScrollTrigger = Object.values(load(id)).find((value) => typeof value?.getAll === 'function');
  return { triggers: ScrollTrigger.getAll().length, lenis: window.lenisCount };
});

const link = (id, style = '') => `<a href="#nada" id="${id}" style="${style}">Enlace ${id}</a>`;
const scene = (content, attributes = 'data-pin="2"') => `<section class="scene" data-color="sky" ${attributes}><div class="scene-stage" style="padding:0">${content}</div></section>`;
const steps = (color = false) => scene(`<div style="height:100%">${[0, 1, 2].map((index) => `<div data-step ${color ? `data-color="${['orange', 'gold', 'sky'][index]}"` : ''} style="height:100%">
  <p style="padding-top:40svh">${link(`paso${index}`)}</p><button id="boton${index}" style="display:block;width:100%;height:30svh">Botón ${index}</button></div>`).join('')}</div>`, 'id="tramo" data-pin="2"');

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
  /** Abre `path`, agrega `html` al final y recién entonces deja llegar las librerías (o las corta) */
  const openWith = async (html, { path = '/ayuda', options, inside = false, fail = false, prepare } = {}) => {
    const page = await newPage(options);
    let release;
    const ready = new Promise((resolve) => { release = resolve; });
    await page.addInitScript(countLenis);
    await page.route((url) => libraries.includes(url.href), async (route) => {
      await ready;
      await (fail ? route.abort() : route.continue());
    });
    const asked = page.waitForRequest((request) => libraries.includes(request.url()));
    await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
    await asked;
    await page.evaluate(([content, nested]) => {
      const main = document.querySelector('main');
      (nested ? main.querySelector(':scope > section:last-of-type') : main).insertAdjacentHTML('beforeend', content);
    }, [html, inside]);
    if (prepare) await page.evaluate(prepare);
    release();
    if (!fail && !prepare) {
      await moving(page);
      await page.waitForTimeout(500);
    }
    return page;
  };
  const DESKTOP = { viewport: { width: 1366, height: 768 } };
  const isActive = (page, selector) => page.locator(selector).evaluate((element) => element.hasAttribute('data-active'));
  /** Va a una parte (0 a 1) del recorrido de un tramo quieto */
  const goTo = async (page, selector, progress) => {
    await page.locator(selector).evaluate((element, part) => window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY + part * (element.offsetHeight - window.innerHeight), behavior: 'instant' }), progress);
    await page.waitForTimeout(250);
  };
  const scrollTop = (page) => page.evaluate(() => Math.round(window.scrollY));

  // 1. GSAP llega a las páginas públicas y nunca a los paneles
  const visitor = await newPage();
  const publicGsap = watchGsap(visitor);
  await visitor.goto(`${BASE}/ayuda`);
  await moving(visitor);
  const libraries = await publicGsap();
  check(libraries.length > 0, 'La página pública debía cargar GSAP: la comprobación de los paneles no sería válida');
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
    const hidden = await hiddenTexts(plain);
    check(hidden.length === 0, `${path} esconde texto sin JavaScript: ${hidden.join(' | ')}`);
  }
  console.log('✔ sin JavaScript todo el texto tiene opacidad 1');

  // 4. Cinco navegaciones internas no dejan restos
  const walker = await openWith(steps() + '<p data-reveal="rise">Aparece</p>', { options: DESKTOP, inside: true });
  check(await isActive(walker, '#tramo'), 'El tramo de prueba debía quedar fijo');
  const busy = await live(walker);
  check(busy.triggers > 0 && busy.lenis === 1, `Conteo inicial inesperado: ${JSON.stringify(busy)}`);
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
  const fresh = await newPage(DESKTOP);
  await fresh.addInitScript(countLenis);
  await fresh.goto(`${BASE}/ayuda`);
  await moving(fresh);
  await fresh.waitForTimeout(400);
  // Ayuda tiene sus propios títulos animados: tras navegar debe haber los mismos que al abrirla de cero
  const expected = await leftovers(fresh);
  check(after.active === expected.active && after.screens === expected.screens, `Quedaron tramos marcados: ${JSON.stringify(after)} frente a ${JSON.stringify(expected)}`);
  const [left, clean] = [await live(walker), await live(fresh)];
  check(left.triggers === clean.triggers && left.lenis === 1 && clean.lenis === 1, `Se acumulan: ${JSON.stringify(left)} frente a ${JSON.stringify(clean)}`);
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
  const watchErrors = (page) => {
    const messages = [];
    page.on('console', (message) => { if (message.type() === 'error' && !message.text().includes('Failed to load resource')) messages.push(message.text()); });
    return messages;
  };
  const photo = '<section class="scene" data-color="night"><div data-expand id="foto"><p>Foto</p></div></section>';
  const expanded = (page) => page.locator('#foto').evaluate((element) => getComputedStyle(element).getPropertyValue('--expand').trim());
  const offline = await openWith(photo + steps(), { fail: true });
  const messages = watchErrors(offline);
  await offline.waitForTimeout(800);
  check(await offline.locator('[data-motion]').count() === 0, 'Hay movimiento sin librerías');
  check((await hiddenTexts(offline)).length === 0, `Texto escondido sin librerías: ${(await hiddenTexts(offline)).join(' | ')}`);
  check(await expanded(offline) === '1', 'Sin librerías la foto queda en su marco pequeño');
  check(messages.length === 0, `Errores en consola: ${messages.join(' | ')}`);
  console.log('✔ sin las librerías la página queda completa');

  // 7. Un error al arrancar deja la página apilada y se informa
  const failing = await openWith(photo + steps(), { prepare: () => { window.MutationObserver = class { constructor() { throw new Error('fallo de prueba'); } }; } });
  const reports = watchErrors(failing);
  await failing.waitForTimeout(800);
  const failed = await leftovers(failing);
  check(failed.active + failed.screens === 0 && !failed.lenis && await failing.locator('[data-motion]').count() === 0, `El error dejó la página a medias: ${JSON.stringify(failed)}`);
  check(await expanded(failing) === '1', 'Tras un error la foto queda en su marco pequeño');
  check(reports.some((text) => text.includes('fallo de prueba')), 'El error al arrancar no se informó en la consola');
  console.log('✔ un error al arrancar se informa y no deja nada a medias');

  // 8. Un tramo cuyo contenido deja de caber vuelve a apilarse
  const tall = (height) => scene(`<div id="crece" style="height:${height}">Contenido</div><p id="final">Final</p>`, 'id="tramo" data-pin="1"');
  const growing = await openWith(tall('50svh') + steps().replace('id="tramo"', 'id="pasos"'), { options: DESKTOP });
  check(await isActive(growing, '#tramo') && await isActive(growing, '#pasos'), 'Los tramos que caben debían quedar fijos');
  await growing.locator('#crece').evaluate((element) => { element.style.height = '150svh'; });
  await growing.waitForTimeout(900);
  check(!await isActive(growing, '#tramo'), 'El contenido creció y el tramo lo recorta');
  check(await isActive(growing, '#pasos'), 'Los pasos en movimiento no deben contar como contenido que no cabe');
  const split = await openWith(tall('600px'), { options: { hasTouch: true, isMobile: true } });
  check(await isActive(split, '#tramo'), 'El tramo debía quedar fijo a 844 px de alto');
  await split.setViewportSize({ width: 390, height: 460 });
  await split.waitForTimeout(900);
  check(!await isActive(split, '#tramo'), 'Con media pantalla el tramo recorta su contenido');
  console.log('✔ lo que deja de caber se apila');

  // 9. Teclado y ratón dentro de los tramos
  const row = `<section class="scene" data-color="night"><div id="fila" data-sideways="2"><div data-track>${[0, 1, 2, 3].map((index) => `<div style="width:60vw;padding:4rem 0">${link(`tarjeta${index}`, 'display:block')}<input id="campo${index}" style="display:block;width:100%"></div>`).join('')}</div></div></section>`;
  const mouse = await openWith(row, { options: DESKTOP });
  await goTo(mouse, '#fila', 0.02);
  for (const id of ['tarjeta1', 'campo1']) {
    const before = await scrollTop(mouse);
    await mouse.evaluate((target) => document.getElementById(target).addEventListener('click', (event) => { event.preventDefault(); event.stopPropagation(); window.pressed = target; }), id);
    const box = await mouse.locator(`#${id}`).boundingBox();
    check(box.x < 1366 && box.x + box.width > 1366, `#${id} debía asomar a medias`);
    await mouse.mouse.click(box.x + 60, box.y + box.height / 2);
    await mouse.waitForTimeout(200);
    check(await mouse.evaluate(() => window.pressed) === id && await scrollTop(mouse) === before, `Pulsar #${id} movió la fila o perdió el clic`);
  }
  await mouse.keyboard.press('Tab');
  await mouse.waitForTimeout(300);
  const reached = await mouse.locator('#tarjeta2').evaluate((element) => ({ focused: element === document.activeElement, box: element.getBoundingClientRect() }));
  check(reached.focused && reached.box.left >= 0 && reached.box.right <= 1366, `Con el teclado la tarjeta no queda a la vista: ${JSON.stringify(reached)}`);

  const short = await openWith(`<section class="scene" data-color="night"><div id="fila" data-sideways="2"><div data-track><div style="width:40vw;position:relative">${link('fuera', 'position:absolute;left:-40px')}</div></div></div></section>`, { options: DESKTOP });
  await goTo(short, '#fila', 0.5);
  const place = await scrollTop(short);
  await short.locator('#fuera').evaluate((element) => element.focus({ preventScroll: true }));
  await short.waitForTimeout(200);
  check(await scrollTop(short) === place, 'Una fila que cabe entera saltó al recibir el foco');

  const opacity = (page, id) => page.locator(`#${id}`).evaluate((element) => Number(getComputedStyle(element.closest('[data-step]')).opacity));
  const fading = await openWith(steps(), { options: DESKTOP });
  for (const [part, id] of [[0.97 / 3, 'paso0'], [1.05 / 3, 'paso1'], [0.1, 'paso2']]) {
    await goTo(fading, '#tramo', part);
    await fading.locator(`#${id}`).evaluate((element) => element.focus({ preventScroll: true }));
    await fading.waitForTimeout(300);
    check(await opacity(fading, id) > 0.99, `#${id} recibe el foco casi invisible (${await opacity(fading, id)})`);
  }
  const panels = await openWith(steps(true), { options: DESKTOP });
  await goTo(panels, '#tramo', 0.98 / 3);
  const under = await panels.evaluate(() => document.elementFromPoint(window.innerWidth / 2, window.innerHeight * 0.65).id);
  check(under === 'boton1', `El clic en el panel que sube llega a «${under}»`);
  console.log('✔ foco y clics dentro de los tramos');

  // 10. El título partido en líneas se lee entero, y los colores de cada escena contrastan
  const titled = await openWith('<div style="height:120svh"></div><h2 class="big-title"><span data-scale="xl" data-reveal="lines" style="--word:5;--length:15">Los datos claros</span></h2>', { options: { viewport: PHONE } });
  check(await titled.locator('.reveal-line').count() > 1, 'El título debía estar partido en líneas');
  const session = await titled.context().newCDPSession(titled);
  const { nodes } = await session.send('Accessibility.getFullAXTree');
  const heading = nodes.find((node) => node.role?.value === 'heading' && node.name?.value.replace(/\s+/g, ' ').trim() === 'Los datos claros');
  check(heading, 'El título partido perdió su nombre');
  const textUnder = (id) => { const node = nodes.find((item) => item.nodeId === id); return (!node.ignored && node.role?.value === 'StaticText' ? `${node.name.value} ` : '') + (node.childIds ?? []).map(textUnder).join(''); };
  check(textUnder(heading.nodeId).replace(/\s+/g, ' ').trim() === 'Los datos claros', `El lector de pantalla solo encuentra «${textUnder(heading.nodeId)}»`);

  const colors = ['orange', 'gold', 'sky', 'paper', 'night'];
  const palette = await openWith(colors.map((color) => `<section class="scene" data-color="${color}"><button class="btn site-cta" id="cta-${color}">Botón</button></section>`).join(''), { options: DESKTOP });
  await palette.keyboard.press('Tab');
  for (const theme of ['light', 'dark']) {
    await palette.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    for (const color of colors) {
      await palette.locator(`#cta-${color}`).focus();
      const poor = await palette.locator(`#cta-${color}`).evaluate((button) => {
        const light = (value) => { const [red, green, blue] = value.match(/[\d.]+/g).map((part) => { const c = part / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * red + 0.7152 * green + 0.0722 * blue; };
        const ratio = (one, two) => { const [low, high] = [light(one), light(two)].sort((a, b) => a - b); return (high + 0.05) / (low + 0.05); };
        const probe = button.parentElement.appendChild(document.createElement('i'));
        const read = (name) => { probe.style.color = `var(${name})`; return getComputedStyle(probe).color; };
        const field = getComputedStyle(button.parentElement).backgroundColor;
        const results = ['--foreground', '--muted-foreground', '--success', '--warning', '--danger', '--info'].flatMap((name) => [[name, ratio(read(name), field), 4.5], [`${name} en tarjeta`, ratio(read(name), read('--card')), 4.5]]);
        results.push(['foco', ratio(getComputedStyle(button).outlineColor, field), 3]);
        probe.remove();
        return results.filter(([, value, minimum]) => value < minimum).map(([name, value]) => `${name} ${value.toFixed(2)}`);
      });
      check(poor.length === 0, `Contraste insuficiente en ${color} (${theme}): ${poor.join(', ')}`);
    }
  }
  console.log('✔ títulos legibles para lectores de pantalla y colores con contraste');

  // 11. La película en medio de la página: no se toca y lo que sigue se mide de nuevo si cambia de alto
  const film = await openWith(`<section class="film" id="pelicula" style="height:300svh"><h2 data-reveal="lines">Película</h2><p data-reveal="rise">Texto</p><p data-count="20">20</p>${scene('<div data-step>Uno</div>', 'id="dentro" data-pin="1"')}</section>${steps()}`, { options: DESKTOP });
  const touched = await film.evaluate(() => Array.from(document.querySelectorAll('#pelicula *')).filter((element) => (element.getAttribute('style') ?? '').match(/opacity|transform|--screens/) || element.matches('[data-active], [data-current], .reveal-line, .count-shown')).length);
  check(touched === 0, `MotionRoot modificó ${touched} elementos dentro de la película`);
  for (const height of ['120svh', '420svh']) {
    await film.locator('#pelicula').evaluate((element, value) => { element.style.height = value; }, height);
    await film.waitForTimeout(900);
    for (const [part, index] of [[0.02, 0], [0.5, 1], [0.98, 2]]) {
      await goTo(film, '#tramo', part);
      check(await film.locator(`#tramo [data-current] #paso${index}`).count() === 1, `Con la película de ${height}, el paso ${index} no coincide con el recorrido`);
    }
  }
  console.log('✔ la película queda aparte y lo que sigue se mide de nuevo');

  await browser.close();
  if (errors.length) throw new Error(`Errores de JavaScript: ${errors.join(' | ')}`);
  console.log('Base de movimiento correcta');
}

main().catch((error) => {
  console.error('FALLO:', error.message);
  process.exit(1);
});
