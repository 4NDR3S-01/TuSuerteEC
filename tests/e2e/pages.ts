/**
 * Ayuda, Sobre nosotros, documentos legales, página no encontrada y error, en un navegador real (Chromium).
 *
 *   DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 npx tsx tests/e2e/pages.ts
 *
 * Requiere la base de PRUEBAS preparada (seed). Cambia el contacto, el organizador y los planes, y al final los restaura.
 *
 * Con la base caída: inicia el servidor con una DATABASE_URL que no responda y agrega SIN_BASE=1. Solo corre esa parte.
 */
import { PrismaClient } from '@prisma/client';
import { chromium, type Page } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const DOWN = process.env.SIN_BASE === '1';
if (!DOWN && !/test/.test(new URL(process.env.DATABASE_URL ?? 'postgresql://x/x').pathname)) {
  console.error('DATABASE_URL debe apuntar a una base de pruebas (su nombre debe contener "test").');
  process.exit(1);
}

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1366, height: 768 };
const VIEWPORTS = [{ width: 320, height: 640 }, PHONE, { width: 768, height: 1024 }, { width: 844, height: 390 }, DESKTOP, { width: 1920, height: 1080 }];
const LEGAL = ['/terminos', '/bases', '/privacidad', '/reembolsos'];
const PAGES: Record<string, string> = {
  '/ayuda': '¿En qué te ayudamos?',
  '/sobre-nosotros': 'Sorteos en línea que puedes comprobar',
  '/terminos': 'Términos y condiciones de uso',
  '/bases': 'Bases generales de los sorteos',
  '/privacidad': 'Política de privacidad',
  '/reembolsos': 'Política de reembolsos',
  '/no-existe': 'Esta página no está',
};

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** Espera a que la página deje de moverse */
const settled = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => {
  let last = -1;
  let still = 0;
  const watch = setInterval(() => {
    still = Math.round(window.scrollY) === last ? still + 1 : 0;
    last = Math.round(window.scrollY);
    if (still < 8) return;
    clearInterval(watch);
    resolve();
  }, 100);
}));

/** Lo que desborda, lo que se pisa y lo que no se lee, medido en la página */
const inspect = (page: Page) => page.evaluate(() => {
  const width = document.documentElement.clientWidth;
  const problems: string[] = [];
  const name = (element: Element) => `${element.tagName.toLowerCase()} «${(element.textContent ?? '').trim().slice(0, 40)}»`;
  const visible = (element: Element) => (element as HTMLElement).checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const area = (element: Element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect();
  };
  if (document.documentElement.scrollWidth > width) problems.push(`desborda ${document.documentElement.scrollWidth - width} px`);
  if (document.querySelectorAll('h1').length !== 1) problems.push(`${document.querySelectorAll('h1').length} títulos h1`);

  const texts = Array.from(document.querySelectorAll('main *, footer *')).filter((element) => visible(element) && Array.from(element.childNodes).some((node) => node.nodeType === 3 && node.textContent!.trim()));
  for (const element of texts) {
    const { left, right } = area(element);
    if ((left < -1 || right > width + 1) && !element.closest('.sr-only')) problems.push(`${name(element)} se sale de la pantalla`);
  }
  // Un título más ancho que su columna pisa lo que tiene al lado
  for (const heading of document.querySelectorAll('main :is(h1, h2, h3)')) {
    if (visible(heading) && !heading.matches('.sr-only') && area(heading).right > heading.getBoundingClientRect().right + 1) problems.push(`${name(heading)} no cabe en su columna`);
  }
  // Zonas táctiles: enlaces y botones que no van dentro de una frase
  for (const target of document.querySelectorAll('main :is(a, button, summary, input)')) {
    if (!visible(target) || target.closest('p, li p, .prose-legal li')) continue;
    const { height } = target.getBoundingClientRect();
    if (height < 40) problems.push(`${name(target)} mide ${Math.round(height)} px de alto`);
  }

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const paint = canvas.getContext('2d', { willReadFrequently: true })!;
  const rgba = (color: string) => {
    paint.clearRect(0, 0, 1, 1);
    paint.fillStyle = color;
    paint.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const over = (top: number[], bottom: number[]) => [0, 1, 2].map((index) => top[index] * top[3] + bottom[index] * (1 - top[3])).concat(1);
  const background = (element: Element | null): number[] => {
    const layers: number[][] = [];
    for (let node = element; node; node = node.parentElement) {
      // El papel de los boletos con troquel va en ::before
      const paper = getComputedStyle(node, '::before');
      const color = rgba((paper.content !== 'none' && paper.position === 'absolute' && rgba(paper.backgroundColor)[3] > 0 ? paper : getComputedStyle(node)).backgroundColor);
      if (color[3] > 0) layers.push(color);
      if (color[3] === 1) break;
    }
    return layers.reverse().reduce((bottom, top) => over(top, bottom), [255, 255, 255, 1]);
  };
  const light = (color: number[]) => {
    const [r, g, b] = color.map((value) => (value / 255 <= 0.03928 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const element of texts) {
    const style = getComputedStyle(element);
    const behind = background(element);
    const [a, b] = [light(over(rgba(style.color), behind)), light(behind)];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) problems.push(`${name(element)} tiene contraste ${ratio.toFixed(2)}`);
  }
  return problems;
});

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', args: ['--no-sandbox'] });
  const errors: string[] = [];
  const open = async (options: Parameters<typeof browser.newContext>[0] = {}) => {
    const context = await browser.newContext({ locale: 'es-EC', viewport: DESKTOP, ...options });
    // tsx agrega esta función a lo que se evalúa en la página
    await context.addInitScript('globalThis.__name = (value) => value');
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    page.on('pageerror', (error) => errors.push(`${page.url()} → ${error.message.slice(0, 140)}`));
    return page;
  };
  const finish = async (message: string) => {
    await browser.close();
    if (errors.length) throw new Error(`Errores de JavaScript: ${errors.join(' | ')}`);
    console.log(message);
  };

  if (DOWN) {
    await withoutDatabase(open);
    return finish('Páginas públicas sin base de datos: correctas');
  }

  const prisma = new PrismaClient();
  const settings = await prisma.app_settings.findMany({ where: { key: { in: ['contact', 'organizer'] } } });
  const plans = await prisma.plans.findMany({ where: { is_active: true }, select: { id: true } });
  assert(plans.length > 0, 'Faltan planes activos: carga el seed');
  const setSettings = async (key: 'contact' | 'organizer', value: Record<string, string>) => {
    await prisma.app_settings.upsert({ where: { key }, update: { value }, create: { key, value } });
  };

  try {
    await setSettings('contact', {});
    await setSettings('organizer', {});

    // 1. Contenido, ancho, títulos, zonas táctiles y contraste en cada tamaño y tema
    for (const colorScheme of ['light', 'dark'] as const) {
      const page = await open({ colorScheme, reducedMotion: 'reduce' });
      for (const [path, title] of Object.entries(PAGES)) {
        for (const viewport of VIEWPORTS) {
          await page.setViewportSize(viewport);
          const response = await page.goto(BASE + path);
          assert(response?.status() === (path === '/no-existe' ? 404 : 200), `${path} respondió ${response?.status()}`);
          await page.getByRole('heading', { level: 1, name: title, exact: true }).waitFor();
          const problems = await inspect(page);
          assert(problems.length === 0, `${path} ${viewport.width}×${viewport.height} ${colorScheme}: ${problems.join('; ')}`);
        }
      }
      await page.context().close();
    }
    console.log('✔ contenido, ancho, un solo h1, zonas táctiles y contraste en 6 tamaños y 2 temas');

    // 2. Cada enlace interno lleva a una página que existe y a un ancla que existe
    const page = await open();
    const links = new Set<string>();
    for (const path of Object.keys(PAGES)) {
      await page.goto(BASE + path);
      for (const href of await page.locator('a[href]').evaluateAll((anchors) => anchors.map((anchor) => (anchor as HTMLAnchorElement).href))) {
        if (href.startsWith(BASE)) links.add(href);
      }
    }
    const anchors = new Map<string, string[]>();
    for (const href of links) {
      const url = new URL(href);
      if (!anchors.has(url.pathname)) anchors.set(url.pathname, []);
      if (url.hash) anchors.get(url.pathname)!.push(decodeURIComponent(url.hash.slice(1)));
    }
    for (const [path, ids] of anchors) {
      const response = await page.goto(BASE + path);
      assert((response?.status() ?? 500) < 400 || path === '/no-existe', `El enlace ${path} respondió ${response?.status()}`);
      for (const id of ids) assert(await page.locator(`[id="${id}"]`).count() === 1, `${path} no tiene el ancla #${id}`);
    }
    console.log(`✔ ${links.size} enlaces internos con su página y su ancla`);

    // 3. Ayuda: se busca, se elige un tema y se abre con el teclado
    await page.goto(`${BASE}/ayuda`);
    await page.waitForLoadState('networkidle');
    const search = page.getByRole('searchbox', { name: 'Buscar en las preguntas frecuentes' });
    const questions = page.locator('main details:visible');
    const all = await questions.count();
    await search.fill('REEMBOLSO');
    await page.getByRole('status').filter({ hasText: /respuesta/ }).first().waitFor();
    assert(await questions.count() < all, 'La búsqueda debía reducir la lista');
    assert(/devolución/.test(await questions.first().innerText()), 'Buscar «reembolso» lleva a las devoluciones');
    await search.press('Enter');
    await page.waitForTimeout(900);
    const firstTop = await questions.first().evaluate((element) => element.getBoundingClientRect().top);
    assert(firstTop > 60 && firstTop < 768, `Al buscar se ve la primera respuesta (${firstTop})`);
    await search.fill('xilófono');
    await page.getByText('No encontramos una respuesta con esas palabras').waitFor();
    await page.getByRole('button', { name: 'Ver todas las preguntas' }).click();
    assert(await questions.count() === all, 'Se vuelve a ver la lista completa');
    await questions.first().locator('summary').focus();
    await page.keyboard.press('Enter');
    assert(await questions.first().evaluate((element) => (element as HTMLDetailsElement).open), 'Una pregunta se abre con el teclado');
    for (const link of await page.getByRole('navigation', { name: 'Temas de ayuda' }).getByRole('link').all()) {
      const id = (await link.getAttribute('href'))!.slice(1);
      // Quien usa la página vuelve arriba antes de tocar otro tema
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await page.waitForTimeout(200);
      await link.click();
      // El desplazamiento suave tarda en darse por terminado; antes de eso, volver arriba de golpe lo desorienta
      await page.waitForTimeout(2200);
      const top = await page.locator(`[id="${id}"]`).evaluate((element) => element.getBoundingClientRect().top);
      assert(top >= 80 && top < 768 * 0.75, `El tema ${id} queda a la vista (${Math.round(top)})`);
    }
    // Al abrir preguntas la página crece: con la rueda se sigue llegando hasta el final
    await page.evaluate(() => { for (const question of document.querySelectorAll<HTMLDetailsElement>('main details')) question.open = true; });
    await page.waitForTimeout(600);
    await page.mouse.move(600, 400);
    for (let turn = 0; turn < 14; turn += 1) {
      await page.mouse.wheel(0, 900);
      await page.waitForTimeout(120);
    }
    await settled(page);
    const left = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight - window.scrollY);
    assert(left < 3, `Con las preguntas abiertas faltan ${Math.round(left)} px para llegar al final`);
    console.log('✔ ayuda: búsqueda, temas y preguntas con teclado');

    // 4. Contacto y organizador: solo lo que está configurado
    const channels = page.locator('#contacto a:is([href^="mailto"], [href^="tel"], [href^="https"])');
    await page.goto(`${BASE}/ayuda`);
    assert(await channels.count() === 0, 'Sin canales no se ofrece ninguno');
    await page.getByText('Todavía no hay un canal de atención publicado').waitFor();
    await setSettings('contact', { whatsapp: '+593 99 123 4567', email: 'una.direccion.bastante.larga@organizacion-de-ejemplo.ec', hours: 'Lunes a viernes, 9:00 a 17:00' });
    await setSettings('organizer', { legalName: 'Organizador de Ejemplo S. A.', taxId: '1790000000001' });
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await page.goto(`${BASE}/ayuda`);
      assert(await channels.count() === 2, `Se ven los dos canales configurados y ninguno más (${await channels.count()})`);
      await page.getByText('Lunes a viernes, 9:00 a 17:00').waitFor();
      const help = await inspect(page);
      await page.goto(`${BASE}/sobre-nosotros`);
      await page.getByText('1790000000001').first().waitFor();
      const about = await inspect(page);
      assert(help.length + about.length === 0, `Con contacto a ${viewport.width} px: ${[...help, ...about].join('; ')}`);
    }
    await page.setViewportSize(DESKTOP);
    console.log('✔ contacto y organizador: solo lo configurado');

    // 5. Legales: el índice lleva a cada sección, en escritorio y en el celular
    for (const [viewport, touch] of [[DESKTOP, false], [PHONE, true]] as const) {
      const reader = await open({ viewport, hasTouch: touch, isMobile: touch });
      for (const path of LEGAL) {
        await reader.goto(BASE + path);
        await reader.waitForLoadState('networkidle');
        const index = reader.getByRole('navigation', { name: 'En este documento' }).filter({ visible: true });
        const titles = await reader.locator('.prose-legal h2').allInnerTexts();
        const count = await index.locator('a').count();
        assert(count === titles.length && count > 3, `${path}: el índice tiene ${count} de ${titles.length} secciones`);
        for (const position of [count - 1, 1]) {
          if (touch) await index.locator('summary').click();
          const link = index.locator('a').nth(position);
          assert((await link.innerText()).trim() === titles[position].trim(), `${path}: el índice dice lo mismo que el título`);
          // Quien toca el enlace ya lo tiene a la vista: el robot no debe mover la página en el mismo instante del clic
          await link.scrollIntoViewIfNeeded();
          await settled(reader);
          await link.click();
          await settled(reader);
          const place = await reader.locator('.prose-legal h2').nth(position).evaluate((heading) => {
            const { left, top, bottom } = heading.getBoundingClientRect();
            const end = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4;
            return { top, end, clear: heading.contains(document.elementFromPoint(left + 8, (top + bottom) / 2)) };
          });
          assert(place.clear && place.top >= 60 && (place.top < 260 || place.end), `${path}: la sección ${position + 1} no queda a la vista (${JSON.stringify(place)})`);
          if (touch) assert(!(await index.locator('details').evaluate((element) => (element as HTMLDetailsElement).open)), `${path}: el índice se cierra al elegir`);
        }
      }
      await reader.context().close();
    }
    // Al imprimir solo queda el documento, en tinta oscura aunque la pantalla esté en tema oscuro
    const paper = await open({ colorScheme: 'dark' });
    await paper.goto(`${BASE}/terminos`);
    await paper.waitForLoadState('networkidle');
    await paper.emulateMedia({ media: 'print' });
    for (const hidden of ['.site-header', '.site-footer', '.legal-index', '.legal-documents']) {
      for (const element of await paper.locator(hidden).all()) assert(!(await element.isVisible()), `${hidden} no debía imprimirse`);
    }
    const ink = await inspect(paper);
    assert(ink.length === 0, `Impreso: ${ink.join('; ')}`);
    assert(await paper.locator('main').evaluate((element) => getComputedStyle(element.closest('.site')!).backgroundColor) === 'rgb(255, 255, 255)', 'Se imprime sobre blanco');
    console.log('✔ legales: índice en escritorio y celular, e impresión');

    // 6. Planes: el menú lleva a la sección; si no hay planes, no promete ninguno
    await page.goto(`${BASE}/ayuda`);
    await page.locator('.site-header nav').getByRole('link', { name: 'Planes', exact: true }).click();
    await page.waitForURL(`${BASE}/#planes`);
    await page.locator('#planes').waitFor();
    await page.waitForFunction(() => Math.abs(document.querySelector('#planes')!.getBoundingClientRect().top) < 120);
    await page.locator('#planes').getByRole('link').first().click();
    await page.waitForURL(/\/iniciar-sesion\?redirectTo=%2Fapp%2Fplanes/);
    await prisma.plans.updateMany({ data: { is_active: false } });
    await page.goto(`${BASE}/ayuda`);
    assert(await page.getByRole('link', { name: 'Planes', exact: true }).count() === 0, 'Sin planes activos, ni el menú ni el pie los ofrecen');
    await prisma.plans.updateMany({ where: { id: { in: plans.map((plan) => plan.id) } }, data: { is_active: true } });
    console.log('✔ planes: del menú a la sección y de ahí a elegir uno');

    // 7. Sin JavaScript todo se lee y los índices funcionan
    for (const viewport of [PHONE, DESKTOP]) {
      const plain = await open({ javaScriptEnabled: false, viewport });
      for (const path of Object.keys(PAGES)) {
        await plain.goto(BASE + path);
        const text = await plain.locator('main').innerText();
        assert(text.includes(PAGES[path]) && text.length > 60, `${path} sin JavaScript no muestra su contenido`);
      }
      await plain.goto(`${BASE}/ayuda`);
      assert(await plain.getByRole('searchbox').count() === 0, 'Sin JavaScript no se ofrece un buscador que no responde');
      await plain.locator('main summary').first().click();
      assert(await plain.locator('main details').first().evaluate((element) => (element as HTMLDetailsElement).open), 'Sin JavaScript las preguntas se abren');
      await plain.context().close();
    }
    console.log('✔ sin JavaScript');

    // 8. Con teclado: el foco siempre se ve y nunca queda detrás del menú
    for (const viewport of [PHONE, DESKTOP]) {
      const keyboard = await open({ viewport, reducedMotion: 'reduce' });
      for (const path of ['/ayuda', '/sobre-nosotros', '/terminos', '/no-existe']) {
        await keyboard.goto(BASE + path);
        await keyboard.waitForLoadState('networkidle');
        for (let step = 0; step < 45; step += 1) {
          await keyboard.keyboard.press('Tab');
          // «Saltar al contenido» tarda un instante en retirarse de encima
          await keyboard.evaluate(() => Promise.allSettled(document.getAnimations().filter((animation) => animation instanceof CSSTransition).map((animation) => animation.finished)).then(() => undefined));
          const state = await keyboard.evaluate(() => {
            const element = document.activeElement;
            if (!element || element === document.body) return null;
            const { left, top, width, height } = element.getBoundingClientRect();
            const outline = getComputedStyle(element);
            const hit = document.elementFromPoint(Math.min(left + width / 2, window.innerWidth - 1), Math.min(top + height / 2, window.innerHeight - 1));
            return {
              name: (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 40),
              ringed: (outline.outlineStyle !== 'none' && parseFloat(outline.outlineWidth) >= 2) || outline.boxShadow !== 'none',
              clear: Boolean(element.closest('.site-header, .skip-link') || (hit && (element.contains(hit) || hit.contains(element)))),
            };
          });
          if (!state) break;
          assert(state.ringed && state.clear, `${path} ${viewport.width} px: foco ${state.ringed ? 'tapado' : 'invisible'} en «${state.name}»`);
        }
      }
      await keyboard.context().close();
    }
    console.log('✔ foco visible con teclado');
  } finally {
    await prisma.app_settings.deleteMany({ where: { key: { in: ['contact', 'organizer'] } } });
    for (const { key, value } of settings) await prisma.app_settings.create({ data: { key, value: value as object } });
    await prisma.plans.updateMany({ where: { id: { in: plans.map((plan) => plan.id) } }, data: { is_active: true } });
    await prisma.$disconnect();
  }
  await finish('Ayuda, nosotros, legales y errores correctos');
}

/** La base no responde: lo que no la necesita se ve, y lo demás explica el problema y ofrece una salida */
async function withoutDatabase(open: (options?: object) => Promise<Page>) {
  for (const viewport of [PHONE, DESKTOP]) {
    const page = await open({ viewport, reducedMotion: 'reduce' });
    for (const [path, title] of [['/iniciar-sesion', 'Ingresar'], ['/registro', 'Crear cuenta'], ['/ayuda', PAGES['/ayuda']], ['/sobre-nosotros', PAGES['/sobre-nosotros']]]) {
      const response = await page.goto(BASE + path);
      assert(response?.status() === 200, `${path} sin base respondió ${response?.status()}`);
      await page.locator('h1').waitFor();
      console.log(`  ${path}: ${await page.locator('h1').innerText()} (${title})`);
      assert(await page.locator('.site-footer').isVisible(), `${path} sin base perdió el pie`);
    }
    await page.goto(`${BASE}/ayuda`);
    await page.getByText('No pudimos cargar los canales de atención').waitFor();
    // Los plazos y el responsable salen de la base: mejor no mostrarlos que mostrar otros
    for (const path of ['/', '/sorteos', '/resultados', '/bases', '/terminos']) {
      await page.goto(BASE + path);
      await page.getByRole('heading', { level: 1, name: 'No pudimos cargar esta página' }).waitFor();
      const problems = await inspect(page);
      assert(problems.length === 0, `${path} con error a ${viewport.width} px: ${problems.join('; ')}`);
      await page.locator('main').getByRole('button', { name: 'Reintentar' }).click();
      await page.getByRole('heading', { level: 1, name: 'No pudimos cargar esta página' }).waitFor();
      // La cabecera mide 0 de alto: lo que se ve es la barra que flota
      await page.locator('.site-bar').waitFor();
    }
    await page.locator('main').getByRole('link', { name: 'Pedir ayuda' }).click();
    await page.waitForURL(`${BASE}/ayuda`);
    await page.getByRole('heading', { level: 1, name: PAGES['/ayuda'] }).waitFor();
    const missing = await page.goto(`${BASE}/no-existe`);
    assert(missing?.status() === 404, 'La página no encontrada no depende de la base');
    await page.context().close();
  }
  console.log('✔ sin base: ingreso, registro, ayuda y nosotros se ven; el resto explica y ofrece salida');
}

main().catch((error) => {
  console.error('FALLO:', error.message);
  process.exit(1);
});
