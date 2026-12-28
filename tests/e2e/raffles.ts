/**
 * Lista y detalle de los sorteos en celular y escritorio (Chromium): filtros, estados, galería y compra siempre a mano.
 *
 *   DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 CHROMIUM_PATH=/usr/bin/chromium npx tsx tests/e2e/raffles.ts
 *
 * Crea sus sorteos en la base de PRUEBAS y al terminar los borra. Mientras corre, oculta los demás.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Prisma, PrismaClient } from '@prisma/client';
import { chromium, type Page } from 'playwright-core';
import { makePhotos } from './fixtures/make-photos';

if (!process.env.DATABASE_URL?.includes('tusuerte_test')) {
  console.error('Este recorrido solo corre contra la base de pruebas (tusuerte_test)');
  process.exit(1);
}

const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1366, height: 768 };
const prisma = new PrismaClient();
const suffix = Date.now().toString(36);
const day = (days: number) => new Date(Date.now() + days * 86_400_000);

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

type Kind = 'car' | 'phone' | 'beach' | 'broken';
const SIZES = { car: [2000, 860, true], phone: [900, 1800, true], beach: [2400, 1600, false], broken: [1600, 900, false] } as const;
const kinds = new Map<string, Kind>();

function photos(...list: Array<[Kind, string?]>) {
  return {
    create: list.map(([kind, caption], position) => {
      const file = `${randomUUID()}.webp`;
      const [width, height, transparent] = SIZES[kind];
      kinds.set(file, kind);
      return { url: `/api/files/raffle-prizes/${file}`, caption: caption ?? null, position, width, height, transparent };
    }),
  };
}

async function createRaffles() {
  const create = (name: string, data: Partial<Prisma.rafflesUncheckedCreateInput>) => {
    const main = (data.photos as ReturnType<typeof photos> | undefined)?.create[0]?.url ?? null;
    return prisma.raffles.create({
      data: {
        title: `${name} ${suffix}`, prize_description: `Premio de ${name}`, description: `Descripción de ${name}`, terms: `Condición propia de ${name}`, prize_category: 'other',
        status: 'active', entry_mode: 'tickets_only', ticket_price: 5, total_winners: 1, start_date: day(-1), end_date: day(10), draw_date: day(12), image_url: main, ...data,
      },
      select: { id: true, title: true },
    });
  };
  return {
    open: await create('Viaje', { prize_category: 'travel', photos: photos(['beach', 'La playa'], ['phone', 'De frente'], ['beach'], ['car', 'Para llegar'], ['beach'], ['beach'], ['phone'], ['beach', 'La última']) }),
    single: await create('Auto', { prize_category: 'vehicles', photos: photos(['beach']) }),
    broken: await create('Consola', { prize_category: 'electronics', photos: photos(['beach'], ['broken', 'No carga'], ['phone']) }),
    lost: await create('Tableta', { prize_category: 'electronics', photos: photos(['broken']) }),
    cash: await create('Efectivo', { prize_category: 'cash', cash_amount: 1500, total_winners: 3 }),
    paused: await create('Pausado', { automation_paused_at: day(-0.1) }),
    upcoming: await create('Próximo', { start_date: day(3) }),
    overdue: await create('Vencido', { end_date: null, draw_date: day(-0.5) }),
    plan: await create('Suscriptores', { entry_mode: 'subscribers_only', ticket_price: null }),
    drawn: await create('Sorteado', { status: 'drawn', end_date: day(-3), draw_date: day(-2), drawn_at: day(-2), total_winners: 2 }),
    canceled: await create('Cancelado', { status: 'canceled', cancel_reason: 'No se alcanzó la meta.' }),
  };
}
type Raffles = Awaited<ReturnType<typeof createRaffles>>;

async function noOverflow(page: Page, where: string) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(extra <= 0, `Desborde de ${extra} px en ${where}`);
}

const card = (page: Page, title: string) => page.locator('main article').filter({ hasText: title });
const buyLink = (page: Page, id: string) => page.locator(`main a[href="/app/sorteos/${id}"]`);
const bar = (page: Page) => page.locator('.buy-bar a');
const scrollTo = (page: Page, selector: string, block: ScrollLogicalPosition = 'center') =>
  page.locator(selector).first().evaluate((element, position) => element.scrollIntoView({ block: position, behavior: 'instant' }), block);
const inScreen = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((element) => {
    const { top, bottom } = element.getBoundingClientRect();
    return top >= 0 && bottom <= window.innerHeight;
  });

async function emptyList(page: Page) {
  await page.goto(`${BASE}/sorteos`);
  await page.getByRole('heading', { name: 'Ahora no hay sorteos en venta' }).waitFor();
  check((await page.getByText('Ningún sorteo coincide').count()) === 0, 'Sin sorteos no hay búsqueda que corregir');
}

async function filters(page: Page, raffles: Raffles) {
  await page.goto(`${BASE}/sorteos`);
  const form = page.getByRole('search');
  await form.getByLabel('Categoría').selectOption('travel');
  await form.getByLabel('Buscar sorteo').fill(suffix);
  await form.getByRole('button', { name: 'Filtrar' }).click();
  await page.waitForURL(/category=travel/);
  check(page.url().includes(`q=${suffix}`), 'La búsqueda no quedó en la dirección');
  const filtered = async (when: string) => {
    await card(page, raffles.open.title).waitFor();
    check((await page.locator('main article').count()) === 1, `${when}: el filtro no se aplicó`);
    check((await form.getByLabel('Categoría').inputValue()) === 'travel' && (await form.getByLabel('Buscar sorteo').inputValue()) === suffix, `${when}: el formulario no muestra el filtro`);
  };
  await filtered('Al filtrar');
  const url = page.url();

  // Toda la tarjeta es un enlace: se pulsa la foto, no el título
  await card(page, raffles.open.title).evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const box = await card(page, raffles.open.title).boundingBox();
  check(box, 'La tarjeta no se ve');
  await page.mouse.click(box.x + box.width / 2, box.y + 60);
  await page.waitForURL(`${BASE}/sorteos/${raffles.open.id}`);
  await page.goBack();
  await page.waitForURL(url);
  await filtered('Al volver atrás');

  await page.getByRole('link', { name: 'Quitar filtros' }).click();
  await page.waitForURL(`${BASE}/sorteos`);
  await card(page, raffles.cash.title).waitFor();
  check((await form.getByLabel('Categoría').inputValue()) === '' && (await form.getByLabel('Buscar sorteo').inputValue()) === '', 'Al quitar los filtros el formulario los sigue mostrando');

  await page.goto(`${BASE}/sorteos?q=nada-que-ver-${suffix}`);
  await page.getByRole('heading', { name: 'Ningún sorteo coincide con tu búsqueda' }).waitFor();
  check((await page.getByText('Ahora no hay sorteos en venta').count()) === 0, 'Sin coincidencias no significa sin sorteos');
}

async function listStates(page: Page, raffles: Raffles) {
  await page.goto(`${BASE}/sorteos`);
  const says = async (raffle: { title: string }, text: string | RegExp, buys: boolean) => {
    const content = await card(page, raffle.title).innerText();
    check(typeof text === 'string' ? content.includes(text) : text.test(content), `${raffle.title}: falta ${text} en «${content}»`);
    check(content.includes('Comprar boleto') === buys, `${raffle.title}: ${buys ? 'falta' : 'sobra'} el botón de compra`);
  };
  await says(raffles.open, /Se sortea el/, true);
  await says(raffles.cash, 'para cada ganador', true);
  await says(raffles.paused, 'En pausa', false);
  await says(raffles.upcoming, /Abre el \d/, false);
  await says(raffles.overdue, 'Resultado pendiente', false);
  await says(raffles.plan, 'Incluido en tu plan', false);
  check(!(await page.locator('main').innerText()).includes('entre 3 ganadores'), 'La lista da a entender que el premio se divide');
  await noOverflow(page, '/sorteos');
}

async function detailStates(page: Page, raffles: Raffles) {
  const cases: Array<[{ id: string; title: string }, string | RegExp]> = [
    [raffles.paused, 'Sorteo en pausa'],
    [raffles.upcoming, /La participación abre el \d/],
    [raffles.overdue, 'Resultado pendiente'],
    [raffles.canceled, 'No se alcanzó la meta.'],
    [raffles.plan, 'Ver planes'],
    [raffles.drawn, 'Ver resultados y verificar'],
  ];
  for (const [raffle, text] of cases) {
    await page.goto(`${BASE}/sorteos/${raffle.id}`);
    await page.locator('#comprar').getByText(text).first().waitFor();
    check((await page.locator('.buy-bar').count()) === 0, `${raffle.title}: hay barra y no se puede comprar`);
    check((await buyLink(page, raffle.id).count()) === 0, `${raffle.title}: hay botón de compra`);
    for (const heading of ['Qué incluye', 'Sobre este sorteo', 'Condiciones', 'Cómo se elige al ganador']) await page.getByRole('heading', { name: heading, exact: true }).waitFor();
    await page.getByText('Paga solo con los datos que te mostramos dentro de tu cuenta. Nunca te pediremos pagos por mensajes privados.').waitFor();
    await noOverflow(page, raffle.title);
  }
  await page.goto(`${BASE}/sorteos/${raffles.cash.id}`);
  const text = await page.locator('main').innerText();
  check(text.includes('$1.500') && text.includes('para cada ganador') && !text.includes('entre 3 ganadores'), 'El monto no dice que es para cada ganador');
}

/** En el celular la barra acompaña hasta el panel y descansa después del contenido, sin tapar nada */
async function buyBar(page: Page, raffles: Raffles) {
  await page.goto(`${BASE}/sorteos/${raffles.open.id}`);
  const shown = (visible: boolean, when: string) =>
    bar(page).waitFor({ state: visible ? 'visible' : 'hidden', timeout: 5000 }).catch(() => { throw new Error(`${when}, la barra ${visible ? 'debía verse' : 'debía irse'}`); });
  await shown(true, 'Al abrir');
  check(await inScreen(page, '.buy-bar a'), 'La barra no está en la primera pantalla');
  check((await page.locator('.buy-bar').innerText()).includes('$5,00'), 'La barra no dice el precio');
  await scrollTo(page, '#comprar');
  await shown(false, 'Con el panel a la vista');
  // Al final de la página, y con el pie justo por asomar, se puede leer todo
  const covers = async (selector: string) => {
    const [barBox, box] = [await page.locator('.buy-bar').boundingBox(), await page.locator(selector).last().boundingBox()];
    check(barBox && box, `No se encuentra ${selector}`);
    return Math.min(barBox.y + barBox.height, box.y + box.height) - Math.max(barBox.y, box.y) > 1;
  };
  for (const edge of ['bottom', 'top'] as const) {
    await page.locator('.site-footer').evaluate((footer, side) => window.scrollBy({ top: footer.getBoundingClientRect()[side] - window.innerHeight, behavior: 'instant' }), edge);
    await shown(true, 'Al final');
    check(!(await covers('.site-footer')), 'La barra tapa el pie');
    check(!(await covers('.prize-details p')), 'La barra tapa el último contenido');
  }

  await scrollTo(page, 'main h2:last-of-type');
  await shown(true, 'Pasado el panel');
  await bar(page).click();
  await shown(false, 'Al pulsar la barra');
  await page.waitForFunction((id) => {
    const box = document.querySelector(`main a[href="/app/sorteos/${id}"]`)!.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= window.innerHeight;
  }, raffles.open.id, { timeout: 5000 });
}

/** En escritorio la compra está en la primera pantalla y acompaña todo el recorrido */
async function sidePanel(page: Page, raffles: Raffles) {
  await page.goto(`${BASE}/sorteos/${raffles.open.id}`);
  const button = `main a[href="/app/sorteos/${raffles.open.id}"]`;
  check(await inScreen(page, button), 'El botón de compra no está en la primera pantalla');
  for (const heading of ['Qué incluye', 'Condiciones', 'Cómo se elige al ganador']) {
    await page.getByRole('heading', { name: heading, exact: true }).evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
    check(await inScreen(page, button), `En «${heading}» no se ve el botón de compra`);
  }
  check(!(await bar(page).isVisible()), 'En escritorio sobra la barra');
}

async function gallery(page: Page, raffles: Raffles) {
  await page.goto(`${BASE}/sorteos/${raffles.open.id}`);
  const region = page.getByRole('region', { name: 'Fotos del premio' });
  const at = async (position: string, how: string) => {
    await region.getByText(`Foto ${position}`, { exact: true }).waitFor({ timeout: 5000 }).catch(() => { throw new Error(`${how}: se esperaba la foto ${position}`); });
    // La foto que se anuncia es la que se ve
    const index = Number(position.split(' ')[0]) - 1;
    await page.waitForFunction((number) => {
      const strip = document.querySelector('.gallery-strip')!;
      const slide = strip.children[number].getBoundingClientRect();
      return Math.abs(slide.left - strip.getBoundingClientRect().left) < 2;
    }, index, { timeout: 5000 });
  };
  await region.scrollIntoViewIfNeeded();
  await at('1 de 8', 'Al abrir');
  await region.getByRole('button', { name: 'Foto siguiente' }).click();
  await at('2 de 8', 'Botón siguiente');
  await page.keyboard.press('ArrowRight');
  await at('3 de 8', 'Flecha derecha');
  await page.keyboard.press('ArrowLeft');
  await at('2 de 8', 'Flecha izquierda');
  const thumbnail = region.getByRole('button', { name: 'Ver foto 8: La última' });
  await thumbnail.focus();
  await page.keyboard.press('Enter');
  await at('8 de 8', 'Miniatura con el teclado');
  check((await thumbnail.getAttribute('aria-current')) === 'true', 'La miniatura actual no está marcada');
  check((await region.locator('.gallery-strip img').count()) === 8, 'Faltan fotos para el lector de pantalla');
  await region.locator('.gallery-strip').evaluate((strip) => { strip.scrollLeft = 0; });
  await at('1 de 8', 'Deslizando');
  // Toda la foto entra en su lugar, sea vertical u horizontal
  const cropped = await region.locator('.gallery-strip img').evaluateAll((images) => images.filter((image) => {
    const box = image.getBoundingClientRect();
    const slide = image.closest('li')!.getBoundingClientRect();
    const ratio = Number(image.getAttribute('width')) / Number(image.getAttribute('height'));
    return box.width > slide.width + 1 || box.height > slide.height + 1 || Math.abs(box.width / box.height - ratio) > 0.03;
  }).length);
  check(cropped === 0, `${cropped} fotos salen cortadas o deformadas`);
  await noOverflow(page, 'la galería');

  await page.goto(`${BASE}/sorteos/${raffles.single.id}`);
  await region.locator('img').waitFor();
  check((await region.getByRole('button').count()) === 0, 'Con una sola foto sobran los controles');

  await page.goto(`${BASE}/sorteos/${raffles.broken.id}`);
  await region.scrollIntoViewIfNeeded();
  await at('1 de 2', 'Con una foto que no carga');
  check((await region.getByText('No carga').count()) === 0, 'Queda el texto de la foto que no cargó');

  await page.goto(`${BASE}/sorteos/${raffles.lost.id}`);
  await page.locator('.prize-details').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => {
    const scenes = Array.from(document.querySelectorAll<HTMLElement>('.prize-details > .scene'));
    return scenes.length > 0 && scenes.every((scene) => !scene.offsetHeight || scene.textContent!.trim());
  }, undefined, { timeout: 5000 }).catch(() => { throw new Error('Si no carga ninguna foto queda una franja vacía'); });

  await page.goto(`${BASE}/sorteos/${raffles.cash.id}`);
  check((await region.count()) === 0, 'Sin fotos no hay galería');
}

async function sharing(raffles: Raffles) {
  const html = await (await fetch(`${BASE}/sorteos/${raffles.open.id}`)).text();
  check(/property="og:image" content="[^"]+\.webp\?w=960"/.test(html), 'La imagen para compartir no usa el ancho de 960');
}

async function main() {
  const folder = await mkdtemp(path.join(tmpdir(), 'tusuerte-fotos-'));
  const files = await makePhotos(folder);
  const hidden = await prisma.raffles.findMany({ where: { status: 'active' }, select: { id: true } });
  await prisma.raffles.updateMany({ where: { id: { in: hidden.map(({ id }) => id) } }, data: { status: 'draft' } });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', args: ['--no-sandbox'] });
  const errors: string[] = [];
  let raffles: Raffles | null = null;

  const visit = async (viewport: { width: number; height: number }, name: string, steps: (page: Page) => Promise<void>) => {
    const context = await browser.newContext({ viewport, locale: 'es-EC', hasTouch: viewport === PHONE });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(`${viewport.width} px ${page.url()} → ${error.message.slice(0, 120)}`));
    // Las fotos no están en el servidor: responde el navegador
    await page.route('**/api/files/raffle-prizes/**', (route) => {
      const kind = kinds.get(path.basename(new URL(route.request().url()).pathname));
      return kind && kind !== 'broken' ? route.fulfill({ path: files[kind] }) : route.fulfill({ status: 404 });
    });
    await steps(page);
    await context.close();
    console.log(`✔ ${viewport.width} px: ${name}`);
  };

  try {
    await visit(PHONE, 'sin sorteos', emptyList);
    const created = (raffles = await createRaffles());
    for (const viewport of [PHONE, DESKTOP]) {
      await visit(viewport, 'filtros en la dirección y al volver atrás', (page) => filters(page, created));
      await visit(viewport, 'estados en la lista', (page) => listStates(page, created));
      await visit(viewport, 'estados en el detalle', (page) => detailStates(page, created));
      await visit(viewport, 'galería', (page) => gallery(page, created));
    }
    await visit(PHONE, 'barra de compra', (page) => buyBar(page, created));
    await visit(DESKTOP, 'panel de compra', (page) => sidePanel(page, created));
    await sharing(created);
    check(errors.length === 0, `Errores de JavaScript: ${errors.join(' | ')}`);
    console.log('Lista y detalle de los sorteos correctos');
  } finally {
    await browser.close();
    await prisma.raffles.deleteMany({ where: { id: { in: Object.values(raffles ?? {}).map(({ id }) => id) } } });
    await prisma.raffles.updateMany({ where: { id: { in: hidden.map(({ id }) => id) } }, data: { status: 'active' } });
    await rm(folder, { recursive: true });
  }
}

main()
  .catch((error) => {
    console.error('FALLO:', error.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect())
  .then(() => process.exit());
