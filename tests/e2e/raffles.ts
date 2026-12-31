/**
 * Lista y detalle de los sorteos en celular y escritorio (Chromium): filtros, estados, galería y compra siempre a mano.
 *
 *   DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 CHROMIUM_PATH=/usr/bin/chromium npx tsx tests/e2e/raffles.ts
 *
 * Requiere la base de PRUEBAS con las personas de tests/e2e/create-users.ts.
 * Crea sus sorteos y al terminar los borra. Mientras corre, oculta los demás.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Prisma, PrismaClient } from '@prisma/client';
import { chromium, type BrowserContextOptions, type Page } from 'playwright-core';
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

type Kind = 'car' | 'phone' | 'beach' | 'broken' | 'thumbless';
const SIZES = { car: [2000, 860, true], phone: [900, 1800, true], beach: [2400, 1600, false], broken: [1600, 900, false], thumbless: [2400, 1600, false] } as const;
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
    thumbless: await create('Cámara', { prize_category: 'electronics', photos: photos(['beach'], ['thumbless'], ['car']) }),
    tall: await create('Teléfono', { prize_category: 'electronics', photos: photos(['phone']) }),
    cash: await create('Efectivo', { prize_category: 'cash', cash_amount: 1500, total_winners: 3, min_tickets: 100 }),
    paused: await create('Pausado', { automation_paused_at: day(-0.1) }),
    pausedLate: await create('Detenido', { automation_paused_at: day(-2), end_date: null, draw_date: day(-1) }),
    upcoming: await create('Próximo', { start_date: day(3) }),
    overdue: await create('Vencido', { end_date: null, draw_date: day(-0.5) }),
    plan: await create('Suscriptores', { entry_mode: 'subscribers_only', ticket_price: null }),
    drawn: await create('Sorteado', { status: 'drawn', end_date: day(-3), draw_date: day(-2), drawn_at: day(-2), total_winners: 2 }),
    completed: await create('Entregado', { status: 'completed', end_date: day(-5), draw_date: day(-4), drawn_at: day(-4) }),
    saleClosed: await create('Vendido', { end_date: day(-0.1), draw_date: day(2) }),
    verifying: await create('Verificando', { status: 'verifying', end_date: day(-0.1), draw_date: day(2) }),
    closed: await create('Cerrado', { status: 'closed', end_date: day(-1), draw_date: day(1) }),
    canceled: await create('Cancelado', { status: 'canceled', cancel_reason: 'No se alcanzó la meta.' }),
  };
}
type Raffles = Awaited<ReturnType<typeof createRaffles>>;

async function noOverflow(page: Page, where: string) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(extra <= 0, `Desborde de ${extra} px en ${where}`);
}

const card = (page: Page, title: string) => page.locator('main article').filter({ hasText: title });
const buyLink = (page: Page, id: string) => page.locator(`main a[href="/app/sorteos/${id}/comprar"]`);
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
  // El precio no se confunde con el premio
  for (const raffle of [raffles.open, raffles.cash]) check(/Cada boleto\s+\$5,00/.test(await card(page, raffle.title).innerText()), `${raffle.title}: el precio no dice que es de cada boleto`);
  check(!(await card(page, raffles.plan.title).innerText()).includes('Cada boleto'), 'Con plan no hay precio por boleto');
  await noOverflow(page, '/sorteos');
}

/** Direcciones escritas a mano o rotas: la página responde y solo cuenta lo que entiende */
async function oddAddresses(page: Page, raffles: Raffles, path: string) {
  const open = async (query: string) => {
    const response = await page.goto(`${BASE}${path}?${query}`);
    check(response?.status() === 200, `${path}?${query.slice(0, 40)} responde ${response?.status()}`);
    await page.getByRole('search').waitFor();
  };
  for (const query of ['', 'q=', 'q=%00', 'category=&mode=&sort=', 'category=nada&mode=nada&sort=nada', 'category=toString', 'mode=constructor', 'category=__proto__&sort=toString']) {
    await open(query);
    await card(page, raffles.cash.title).waitFor({ timeout: 5000 }).catch(() => { throw new Error(`${path}?${query}: un valor desconocido filtró la lista`); });
    check((await page.getByRole('link', { name: 'Quitar filtros' }).count()) === 0, `${path}?${query}: ofrece quitar filtros que no hay`);
  }
  // Repetido: vale el primero
  await open(`category=travel&category=cash&q=${suffix}&q=otro`);
  await card(page, raffles.open.title).waitFor();
  check((await page.locator('main article').count()) === 1, 'Con la categoría repetida no vale la primera');
  await open(`q=${'x'.repeat(4000)}`);
  check((await page.locator('main article').count()) === 0, 'Una búsqueda larguísima encontró algo');
}

/** La lista del panel lee la dirección igual que la pública */
async function oddPanelAddresses(page: Page, raffles: Raffles) {
  await page.goto(`${BASE}/iniciar-sesion`);
  await page.locator('#email').fill('ana@test.local');
  await page.locator('#password').fill('Clave12345');
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await page.waitForURL((url) => url.pathname.startsWith('/app'), { timeout: 15000 });
  await oddAddresses(page, raffles, '/app/sorteos');
}

/** Un sorteo en pausa puede haber pasado su fecha: no se anuncia como si faltara */
async function pausedLate(page: Page, raffles: Raffles) {
  await page.goto(`${BASE}/sorteos`);
  check(!(await card(page, raffles.pausedLate.title).innerText()).includes('Se sortea el'), 'La lista anuncia una fecha que ya pasó');
  await page.goto(`${BASE}/sorteos/${raffles.pausedLate.id}`);
  const text = await page.locator('#comprar').innerText();
  check(text.includes('Sorteo en pausa') && !text.includes('Se sortea el'), 'El panel anuncia una fecha que ya pasó');
  check(/Estaba previsto para el\s+\d/.test(text), 'El panel no dice para cuándo estaba previsto');
}

/** Con el celular acostado el premio también se ve en la primera pantalla */
async function sideways(page: Page, raffles: Raffles) {
  for (const raffle of [raffles.open, raffles.tall, raffles.cash]) {
    await page.goto(`${BASE}/sorteos/${raffle.id}`);
    const seen = await page.evaluate(() => {
      const picture = document.querySelector('.prize-picture')!.getBoundingClientRect();
      return { height: Math.min(picture.bottom, document.querySelector('.buy-bar')!.getBoundingClientRect().top) - picture.top, width: picture.width };
    });
    check(seen.height >= 180 && seen.width >= 250, `${raffle.title}: del premio solo se ven ${Math.round(seen.width)}x${Math.round(seen.height)} px`);
    check(await inScreen(page, '.prize-stage-title'), `${raffle.title}: el título no cabe`);
    await noOverflow(page, raffle.title);
  }
}

/** Sin JavaScript o sin movimiento está todo: premio, precio, botón y textos */
async function plain(page: Page, raffles: Raffles) {
  await page.goto(`${BASE}/sorteos`);
  check(await card(page, raffles.open.title).isVisible(), 'Falta la tarjeta');
  await page.goto(`${BASE}/sorteos/${raffles.open.id}`);
  for (const heading of ['Qué incluye', 'Condiciones', 'Cómo se elige al ganador']) {
    const title = page.getByRole('heading', { name: heading, exact: true });
    await title.scrollIntoViewIfNeeded();
    const opacity = await title.evaluate((element) => {
      let value = 1;
      for (let node: Element | null = element; node; node = node.parentElement) value *= Number(getComputedStyle(node).opacity);
      return value;
    });
    check((await title.isVisible()) && opacity === 1, `«${heading}» no se ve`);
  }
  check(await buyLink(page, raffles.open.id).isVisible(), 'Falta el botón de compra');
  check(await page.locator('.prize-picture img').isVisible(), 'Falta la foto del premio');
  await noOverflow(page, 'el detalle');
}

async function withoutScript(page: Page, raffles: Raffles) {
  await plain(page, raffles);
  check(!(await page.locator('.gallery-controls').isVisible()), 'Sin JavaScript los controles de la galería no hacen nada');
  if (page.viewportSize()!.width === PHONE.width) check(await bar(page).isVisible(), 'Sin JavaScript falta la barra');
}

async function reducedMotion(page: Page, raffles: Raffles) {
  await plain(page, raffles);
  // La foto se coloca de una vez, sin deslizarse
  await scrollTo(page, '.gallery');
  await page.getByRole('button', { name: 'Foto siguiente' }).click();
  const moved = await page.locator('.gallery-strip').evaluate((strip) => Math.abs(strip.scrollLeft - strip.clientWidth));
  check(moved < 2, 'Con movimiento reducido la galería se desliza');
}

async function detailStates(page: Page, raffles: Raffles) {
  const cases: Array<[{ id: string; title: string }, string | RegExp]> = [
    [raffles.paused, 'Sorteo en pausa'],
    [raffles.upcoming, /La participación abre el \d/],
    [raffles.overdue, 'Resultado pendiente'],
    [raffles.canceled, 'No se alcanzó la meta.'],
    [raffles.plan, 'Ver planes'],
    [raffles.drawn, 'Ver resultados y verificar'],
    [raffles.completed, 'Ver resultados y verificar'],
    [raffles.saleClosed, /La participación está cerrada\. El sorteo será el \d/],
    [raffles.verifying, 'Verificando los últimos pagos'],
    [raffles.closed, /La participación está cerrada\. El sorteo será el \d/],
  ];
  for (const [raffle, text] of cases) {
    await page.goto(`${BASE}/sorteos/${raffle.id}`);
    await page.locator('#comprar').getByText(text).first().waitFor();
    check((await page.locator('.buy-bar').count()) === 0, `${raffle.title}: hay barra y no se puede comprar`);
    check((await buyLink(page, raffle.id).count()) === 0, `${raffle.title}: hay botón de compra`);
    for (const heading of ['Qué incluye', 'Sobre este sorteo', 'Condiciones', 'Cómo se elige al ganador']) await page.getByRole('heading', { name: heading, exact: true }).waitFor();
    await page.getByText('Paga solo con los datos que te mostramos dentro de tu cuenta. Nunca te pediremos pagos por mensajes privados.').waitFor();
    const live = await page.locator(`#comprar a[href="/sorteos/${raffle.id}/en-vivo"]`).filter({ hasText: 'Seguir el sorteo en vivo' }).count();
    check(live === (raffle === raffles.verifying || raffle === raffles.closed ? 1 : 0), `${raffle.title}: ${live ? 'sobra' : 'falta'} el enlace al sorteo en vivo`);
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
    const box = document.querySelector(`main a[href="/app/sorteos/${id}/comprar"]`)!.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= window.innerHeight;
  }, raffles.open.id, { timeout: 5000 });
}

/** En escritorio la compra está en la primera pantalla y acompaña todo el recorrido */
async function sidePanel(page: Page, raffles: Raffles) {
  await page.goto(`${BASE}/sorteos/${raffles.open.id}`);
  const button = `main a[href="/app/sorteos/${raffles.open.id}/comprar"]`;
  check(await inScreen(page, button), 'El botón de compra no está en la primera pantalla');
  for (const heading of ['Qué incluye', 'Condiciones', 'Cómo se elige al ganador']) {
    await page.getByRole('heading', { name: heading, exact: true }).evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
    check(await inScreen(page, button), `En «${heading}» no se ve el botón de compra`);
  }
  check(!(await bar(page).isVisible()), 'En escritorio sobra la barra');
}

/** El talón con más filas se alcanza entero sin llegar al final de la página */
async function wholePanel(page: Page, raffles: Raffles) {
  const { height } = page.viewportSize()!;
  await page.goto(`${BASE}/sorteos/${raffles.cash.id}`);
  await scrollTo(page, '.prize-details h2');
  const before = await page.evaluate(() => window.scrollY);
  const copy = page.getByRole('button', { name: 'Copiar enlace' });
  // En una portátil cabe; con menos alto el panel se desplaza por dentro
  if (height < DESKTOP.height) await copy.scrollIntoViewIfNeeded();
  const box = await copy.boundingBox();
  check(box && box.y >= 0 && box.y + box.height <= height, `Con ${height} px de alto no se alcanza «Copiar enlace»`);
  check(Math.abs((await page.evaluate(() => window.scrollY)) - before) < 2, `Con ${height} px de alto hay que mover la página para alcanzar «Copiar enlace»`);
}

/** Pulsar rápido cuenta cada pulsación aunque la fila todavía se esté deslizando */
async function quickPresses(page: Page, raffles: Raffles) {
  await page.goto(`${BASE}/sorteos/${raffles.open.id}`);
  const region = page.getByRole('region', { name: 'Fotos del premio' });
  const at = (position: string, how: string) =>
    region.getByText(`Foto ${position} de 8`, { exact: true }).waitFor({ timeout: 5000 }).catch(async () => { throw new Error(`${how}: se esperaba la foto ${position} y dice «${await region.locator('.gallery-count').innerText()}»`); });
  await region.scrollIntoViewIfNeeded();
  await at('1', 'Al abrir');
  const press = (name: string, times: number) => region.getByRole('button', { name }).evaluate((button, count) => { for (let i = 0; i < count; i += 1) (button as HTMLElement).click(); }, times);
  await press('Foto siguiente', 4);
  await at('5', 'Cuatro pulsaciones seguidas');
  await page.waitForTimeout(600);
  await region.locator('.gallery-strip').focus();
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowLeft');
  await at('2', 'Tres flechas seguidas');
  await page.waitForTimeout(600);
  // Después de deslizar con el dedo se sigue desde la foto que se ve
  await region.locator('.gallery-strip').evaluate((strip) => { strip.scrollLeft = strip.clientWidth * 5; });
  await at('6', 'Deslizando');
  await page.waitForTimeout(600);
  await press('Foto siguiente', 1);
  await at('7', 'Después de deslizar');
}

/** Si solo falla la miniatura, la foto grande sigue */
async function lostThumbnail(page: Page, raffles: Raffles) {
  await page.goto(`${BASE}/sorteos/${raffles.thumbless.id}`);
  const region = page.getByRole('region', { name: 'Fotos del premio' });
  await region.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1000);
  await region.getByRole('button', { name: 'Ver foto 2' }).click({ timeout: 5000 });
  await region.getByText('Foto 2 de 3', { exact: true }).waitFor({ timeout: 5000 }).catch(() => { throw new Error('Una miniatura que no carga se llevó la foto grande'); });
  await page.waitForFunction(() => document.querySelectorAll<HTMLImageElement>('.gallery-strip img')[1]?.naturalWidth > 0, undefined, { timeout: 5000 });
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

  const visit = async (viewport: { width: number; height: number }, name: string, steps: (page: Page) => Promise<void>, options: BrowserContextOptions = {}) => {
    const context = await browser.newContext({ viewport, locale: 'es-EC', hasTouch: viewport === PHONE, ...options });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(`${viewport.width} px ${page.url()} → ${error.message.slice(0, 120)}`));
    // Las fotos no están en el servidor: responde el navegador
    await page.route('**/api/files/raffle-prizes/**', (route) => {
      const kind = kinds.get(path.basename(new URL(route.request().url()).pathname));
      if (!kind || kind === 'broken' || (kind === 'thumbless' && route.request().url().endsWith('w=480'))) return route.fulfill({ status: 404 });
      return route.fulfill({ path: files[kind === 'thumbless' ? 'beach' : kind] });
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
      await visit(viewport, 'sorteo en pausa con la fecha pasada', (page) => pausedLate(page, created));
      await visit(viewport, 'galería', (page) => gallery(page, created));
      await visit(viewport, 'pulsaciones rápidas en la galería', (page) => quickPresses(page, created));
      await visit(viewport, 'sin JavaScript', (page) => withoutScript(page, created), { javaScriptEnabled: false });
      await visit(viewport, 'movimiento reducido', (page) => reducedMotion(page, created), { reducedMotion: 'reduce' });
    }
    await visit(DESKTOP, 'direcciones extrañas', (page) => oddAddresses(page, created, '/sorteos'));
    await visit(DESKTOP, 'direcciones extrañas en el panel', (page) => oddPanelAddresses(page, created));
    await visit(DESKTOP, 'miniatura que no carga', (page) => lostThumbnail(page, created));
    await visit({ width: 844, height: 390 }, 'celular acostado', (page) => sideways(page, created));
    for (const height of [DESKTOP.height, 600]) await visit({ width: DESKTOP.width, height }, `todo el panel al alcance con ${height} px de alto`, (page) => wholePanel(page, created));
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
