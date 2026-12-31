/**
 * La portada en todas sus situaciones, en celular y escritorio (Chromium), contra un servidor de producción:
 * cada tipo de premio, fotos que faltan, sin sorteos, sin JavaScript o con sus archivos bloqueados, teclado, volver y recargar. Al final mide su peso y velocidad.
 *
 *   DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 CHROMIUM_PATH=/usr/bin/chromium npx tsx tests/e2e/home.ts
 *
 * Requiere la base de PRUEBAS con el seed. Se corre en la carpeta del servidor: guarda las fotos en su `uploads/`.
 * Oculta los sorteos abiertos mientras prueba y al terminar deja todo como estaba.
 * Con SCREENSHOTS_DIR guarda la primera pantalla de cada situación en los dos temas; con ONLY=texto corre solo las que lo contengan.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Prisma } from '@prisma/client';
import { chromium, type Browser, type BrowserContextOptions, type Page } from 'playwright-core';
import { prisma } from '../../src/lib/db';
import { IMAGE_WIDTHS } from '../../src/lib/image-url';
import { prepareVariants, processImage } from '../../src/lib/images';
import type { RafflePhoto } from '../../src/lib/raffle/photos';
import { UPLOADS_DIR } from '../../src/lib/uploads';
import { makePhotos } from './fixtures/make-photos';

const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const SHOTS = process.env.SCREENSHOTS_DIR ?? null;
const ONLY = process.env.ONLY ?? '';
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1366, height: 768 };
type Phone = { width: number; height: number; density: number };
/** Celulares con que se mide: el de gama media y dos grandes de pantalla muy densa */
const PHONES: Phone[] = [{ ...PHONE, density: 2.6 }, { width: 440, height: 956, density: 3 }, { width: 412, height: 915, density: 3.5 }];
const asPhone = ({ width, height, density }: Phone): BrowserContextOptions => ({ viewport: { width, height }, deviceScaleFactor: density, isMobile: true, hasTouch: true, locale: 'es-EC' });
const PRIZES_DIR = path.join(UPLOADS_DIR, 'raffle-prizes');
/** Borde de abajo del menú flotante */
const MENU_BOTTOM = 68;

/** Celular de gama media con 4G lento: 1,6 Mbps, 150 ms de espera y procesador 4 veces más lento */
const SLOW_NETWORK = { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 };
const SLOW_CPU = 4;
/** tsx envuelve las funciones con __name, que no existe en la página */
const TSX_HELPER = { content: 'window.__name = (value) => value;' };
const LIMITS = { lcp: 2500, cls: 0.1, bytes: 1.5e6, stillScreens: 3 };

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

type Photos = { car: RafflePhoto; phone: RafflePhoto; beaches: RafflePhoto[]; grainy: RafflePhoto[]; wide: RafflePhoto; small: RafflePhoto };
/** Una foto cuyo archivo ya no está */
const lost = (): RafflePhoto => ({ url: `/api/files/raffle-prizes/${randomUUID()}.webp`, caption: null, width: 1600, height: 1000, transparent: false });
type Raffle = Partial<Omit<Prisma.rafflesUncheckedCreateInput, 'photos'>> & { title: string; pics?: RafflePhoto[] };
type Expected = {
  /** Cómo abre: `data-opening`, o la película si no hay sorteo que mostrar */
  opening: 'side' | 'float' | 'expand' | 'amount' | 'title' | 'film';
  button?: string;
  href?: RegExp;
  closeUps?: number;
  more?: boolean;
  /** Textos que se tienen que ver en la primera pantalla */
  texts?: string[];
};
type Situation = { name: string; raffles: Raffle[]; expected: Expected };

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000);
const LONG_TITLE = 'Camioneta doble cabina con tracción en las cuatro ruedas, matrícula al día, seguro por un año y un tanque lleno incluido';
const LONG_WORD = 'Electroencefalografistamentexy';

/** Deja en la base solo estos sorteos a la venta. El primero es el destacado. */
async function setRaffles(raffles: Raffle[]) {
  await prisma.raffles.deleteMany({ where: { description: MARK } });
  for (const [index, { pics = [], ...raffle }] of raffles.entries()) {
    const photos = pics.map((photo, position) => ({ ...photo, position }));
    await prisma.raffles.create({
      data: {
        prize_description: 'Premio de prueba', prize_category: 'other', status: 'active', entry_mode: 'tickets_only', ticket_price: 5,
        start_date: inDays(-1), end_date: inDays(20), draw_date: inDays(22), is_trending: index === 0,
        ...raffle, description: MARK, image_url: pics[0]?.url, photos: { create: photos },
      },
    });
  }
}
const MARK = `portada e2e ${randomUUID()}`;

/** Una foto principal y tres de cerca; la segunda va sin texto corto */
const withCaptions = (photos: RafflePhoto[]) => photos.map((photo, index) => ({ ...photo, caption: [null, 'Tortugas gigantes de cerca', null, 'Ocho días junto al mar'][index] }));

function situations({ car, phone, beaches }: Photos): Situation[] {
  const [beach] = beaches;
  const trip = { title: 'Galápagos para dos', prize_category: 'travel' };
  const other = { title: 'Consola nueva', prize_category: 'electronics', pics: [phone] };
  return [
    { name: 'auto', raffles: [{ title: 'Auto blanco', prize_category: 'vehicles', pics: [car] }], expected: { opening: 'side' } },
    { name: 'tecnologia', raffles: [{ title: 'Teléfono nuevo', prize_category: 'electronics', pics: [phone] }], expected: { opening: 'float' } },
    { name: 'viaje-una-foto', raffles: [{ ...trip, pics: [beach] }], expected: { opening: 'expand', closeUps: 0 } },
    { name: 'cuatro-fotos', raffles: [{ ...trip, pics: withCaptions(beaches) }], expected: { opening: 'expand', closeUps: 3 } },
    { name: 'sin-foto', raffles: [{ ...trip, pics: [] }], expected: { opening: 'title', closeUps: 0 } },
    {
      name: 'dinero-con-monto',
      raffles: [
        { title: 'Efectivo de fin de año', prize_category: 'cash', cash_amount: 12500.5, total_winners: 3 },
        { title: 'Dinero para enero', prize_category: 'cash', cash_amount: 1500, total_winners: 2 },
        { title: 'Dinero con foto', prize_category: 'cash', cash_amount: 2500, total_winners: 4, pics: [beach] },
      ],
      expected: { opening: 'amount', more: true, texts: ['$12.500,50', 'para cada ganador'] },
    },
    { name: 'dinero-un-ganador', raffles: [{ title: 'Efectivo de fin de año', prize_category: 'cash', cash_amount: 1500, pics: [beach] }], expected: { opening: 'amount', texts: ['$1.500'] } },
    { name: 'dinero-sin-monto', raffles: [{ title: 'Efectivo de fin de año', prize_category: 'cash' }], expected: { opening: 'title' } },
    { name: 'titulo-largo', raffles: [{ title: LONG_TITLE, prize_category: 'vehicles', pics: [beach] }, { title: `${LONG_TITLE.slice(0, -1)}s` }], expected: { opening: 'expand', more: true } },
    { name: 'palabra-larga', raffles: [{ title: LONG_WORD, pics: [beach] }, { title: LONG_WORD, pics: [phone] }], expected: { opening: 'expand', more: true } },
    { name: 'palabra-larga-sin-foto', raffles: [{ title: LONG_WORD }], expected: { opening: 'title' } },
    { name: 'varios', raffles: [{ ...trip, pics: [beach] }, other, { title: 'Abre pronto', start_date: inDays(3) }, { title: 'En pausa', automation_paused_at: inDays(-1) }], expected: { opening: 'expand', more: true } },
    { name: 'solo-proximo', raffles: [{ ...trip, pics: [beach], start_date: inDays(3) }], expected: { opening: 'expand', button: 'Ver el premio', texts: ['Abre el '] } },
    { name: 'solo-suscriptores', raffles: [{ ...trip, pics: [beach], entry_mode: 'subscribers_only', ticket_price: null }], expected: { opening: 'expand', button: 'Ver planes', href: /^\/app\/planes$/, texts: ['Incluido en tu plan'] } },
    { name: 'solo-en-pausa', raffles: [{ ...trip, pics: [beach], automation_paused_at: inDays(-1) }], expected: { opening: 'film' } },
    { name: 'ninguno', raffles: [], expected: { opening: 'film' } },
  ];
}

const goTo = async (page: Page, hash = '') => {
  await page.goto(`${BASE}/${hash}`);
  await moving(page);
};
const moving = async (page: Page) => {
  await page.waitForSelector('.site[data-motion="on"][data-ready]', { state: 'attached', timeout: 10000 });
  await page.waitForTimeout(400);
};
const scrollTo = (page: Page, top: number) => page.evaluate((value) => window.scrollTo({ top: value, behavior: 'instant' }), top);
const pageHeight = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight);

/** Baja de a media pantalla hasta el final y llama a `visit` en cada parada */
async function walk(page: Page, visit: (top: number) => Promise<void>) {
  const { height } = page.viewportSize()!;
  for (let top = 0; top < await pageHeight(page); top += height / 2) {
    await scrollTo(page, top);
    await page.waitForTimeout(90);
    await visit(top);
  }
}

/** Lo que se cumple siempre: un h1, un #como-funciona, nada que desborde, colores vecinos distintos y ninguna foto rota */
async function always(page: Page, where: string) {
  const state = await page.evaluate(() => ({
    h1: document.querySelectorAll('h1').length,
    how: document.querySelectorAll('[id="como-funciona"]').length,
    extra: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    colors: Array.from(document.querySelectorAll('main > .scene, main > .film')).filter((scene) => scene.getBoundingClientRect().height > 0).map((scene) => (scene.matches('.film') ? 'film' : getComputedStyle(scene).backgroundColor)),
    footer: getComputedStyle(document.querySelector('.site-footer')!).backgroundColor,
    broken: Array.from(document.querySelectorAll<HTMLImageElement>('main img')).filter((image) => image.complete && image.currentSrc !== '' && image.naturalWidth === 0).length,
  }));
  check(state.h1 === 1, `${where}: hay ${state.h1} h1`);
  check(state.how === 1, `${where}: hay ${state.how} id="como-funciona"`);
  check(state.extra <= 0, `${where}: desborda ${state.extra} px`);
  const colors = [...state.colors, state.footer];
  check(colors.every((color, index) => index === 0 || color !== colors[index - 1]), `${where}: dos escenas seguidas del mismo color: ${colors.join(' | ')}`);
  check(state.broken === 0, `${where}: ${state.broken} fotos rotas a la vista`);
}

/** El elemento se ve entero en la pantalla, sin nada encima */
const inSight = (page: Page, selector: string) => page.locator(selector).first().evaluate((element) => {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
  return left >= 0 && top >= 0 && right <= window.innerWidth && bottom <= window.innerHeight && (element.contains(hit) || Boolean(hit?.contains(element)));
});

/** Palabras de un título partidas en dos líneas, o fuera de la pantalla o de su contenedor */
const cutWords = (page: Page, selector: string) => page.locator(selector).evaluateAll((titles) => titles.flatMap((title) => {
  const cut: string[] = [];
  const reader = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
  for (let node = reader.nextNode(); node; node = reader.nextNode()) {
    for (const match of (node.textContent ?? '').matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      const lines = Array.from(range.getClientRects());
      const inside = lines.every((line) => line.left >= 0 && line.right <= document.documentElement.clientWidth);
      if (new Set(lines.map((line) => Math.round(line.top))).size !== 1 || !inside) cut.push(match[0]);
    }
  }
  return cut;
}));

/** Primera pantalla de un premio: el título libre entre el menú y la foto, y el boleto con su botón a la vista */
async function prizeOpening(page: Page, { name, raffles, expected }: Situation, where: string) {
  const [raffle] = raffles;
  const opening = page.locator('main > .scene:first-child .opening');
  check(await opening.getAttribute('data-opening') === expected.opening, `${where}: abre como «${await opening.getAttribute('data-opening')}»`);
  check((await page.locator('h1').textContent()) === raffle.title, `${where}: el h1 no es el nombre del premio`);
  const button = page.locator('.prize-ticket-stub');
  check((await button.textContent()) === (expected.button ?? 'Participar'), `${where}: el botón dice «${await button.textContent()}»`);
  check((expected.href ?? /^\/sorteos\/[0-9a-f-]{36}$/).test((await button.getAttribute('href')) ?? ''), `${where}: el botón lleva a ${await button.getAttribute('href')}`);
  check(await inSight(page, '.prize-ticket-stub'), `${where}: el botón no se ve en la primera pantalla`);
  check(await inSight(page, '.prize-ticket-body'), `${where}: el precio no se ve en la primera pantalla`);
  for (const text of expected.texts ?? []) check((await opening.innerText()).includes(text), `${where}: falta «${text}» en la primera pantalla`);
  if (raffle.pics?.length) {
    await page.waitForFunction(() => { const photo = document.querySelector<HTMLImageElement>('.opening img'); return photo?.complete && photo.naturalWidth > 0; }, undefined, { timeout: 10000 });
  } else {
    check(await page.locator('.opening img').count() === 0 && (expected.opening === 'amount' || await page.locator('.opening-drawing').isVisible()), `${where}: sin foto debía verse el dibujo de la categoría`);
  }

  const cut = await cutWords(page, 'h1');
  check(cut.length === 0, `${where}: palabras cortadas en el título: ${cut.join(', ')}`);
  const title = await page.locator('h1').evaluate((element, menu) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const text = range.getBoundingClientRect();
    const photo = document.querySelector('.opening-photo');
    const frame = photo ? Number.parseFloat(getComputedStyle(photo).clipPath.replace('inset(', '')) : Infinity;
    const letter = Number.parseFloat(getComputedStyle(element.firstElementChild ?? element).fontSize);
    // La foto puede tapar el pie de las letras grandes, nunca más de un quinto
    return { underMenu: text.top < menu, covered: text.bottom - frame > letter * 0.2 + 1, underTicket: text.bottom > document.querySelector('.prize-ticket')!.getBoundingClientRect().top };
  }, MENU_BOTTOM);
  check(!title.underMenu && !title.covered && !title.underTicket, `${where}: el título queda tapado ${JSON.stringify(title)}`);

  check(await page.locator('.close-up').count() === (expected.closeUps ?? 0), `${where}: hay ${await page.locator('.close-up').count()} fotos de cerca`);
  check(await page.locator('main > .film:first-child').count() === 0, `${where}: la película no debía abrir la página`);
  check(await page.getByRole('heading', { name: 'Más sorteos' }).count() === (expected.more ? 1 : 0), `${where}: «Más sorteos» no corresponde`);
  check(await page.locator('[id="sorteos"]').count() === 1, `${where}: falta el destino de los enlaces a #sorteos`);
  if (expected.more) {
    const cards = await cutWords(page, '.more-raffle h3');
    check(cards.length === 0, `${where}: palabras cortadas en «Más sorteos»: ${cards.join(', ')}`);
    const shown = await page.locator('.more-raffle').allInnerTexts();
    const visible = raffles.slice(1).filter((item) => !item.automation_paused_at);
    check(shown.length === visible.length, `${where}: «Más sorteos» muestra ${shown.length}`);
    for (const item of visible) {
      const card = shown.find((text) => text.includes(item.title)) ?? '';
      if (item.start_date) check(card.includes('Abre el '), `${where}: «${item.title}» no dice cuándo abre`);
      if (item.cash_amount && (item.total_winners ?? 1) > 1) check(card.includes('para cada ganador'), `${where}: «${item.title}» no dice que el monto es para cada ganador`);
    }
  }
  if (name === 'cuatro-fotos') {
    await scrollTo(page, 2 * page.viewportSize()!.height);
    await page.waitForFunction(() => Array.from(document.querySelectorAll<HTMLImageElement>('.close-up img')).every((image) => image.complete && image.naturalWidth > 0), undefined, { timeout: 10000 });
  }
}

/** Sin sorteo que mostrar: la película abre con su primer texto y su botón, y siguen «Compruébalo», «Planes», «Preguntas» y el cierre */
async function filmOpening(page: Page, where: string, frames: string[]) {
  check(await page.locator('main > .film:first-child').count() === 1, `${where}: la película debía abrir la página`);
  check((await page.locator('h1').textContent()) === 'El próximo sorteo está por salir', `${where}: h1 distinto`);
  check(await inSight(page, 'h1') && await inSight(page, '.film .site-cta'), `${where}: el título o el botón no se ven en la primera pantalla`);
  check((await page.locator('.film .site-cta').getAttribute('href')) === '/registro', `${where}: el botón no lleva a crear la cuenta`);
  check((await page.locator('.film-poster').getAttribute('fetchpriority')) === 'high', `${where}: la primera imagen no tiene prioridad`);
  const scenes = await page.locator('main > section').evaluateAll((all) => all.map((scene) => scene.id || (scene.matches('.film') ? 'pelicula' : 'cierre')));
  check(scenes.join() === 'pelicula,transparencia,planes,preguntas,cierre', `${where}: escenas ${scenes.join()}`);
  await page.waitForTimeout(600);
  check(frames.length === 1 && frames[0].endsWith('/000.webp'), `${where}: sin bajar pidió ${frames.length} cuadros`);
}

/** El dinero se lee igual en todo momento: ningún monto cambia mientras se recorre la página */
async function moneyIsStill(page: Page, where: string) {
  check(await page.locator('[data-count]').filter({ hasText: '$' }).count() === 0, `${where}: hay un monto con conteo`);
  const values = await page.evaluate(() => (window as unknown as { money: string[][] }).money);
  check(values.length > 0, `${where}: no se vio ningún monto`);
  const changed = values.filter((texts) => new Set(texts).size > 1);
  check(changed.length === 0, `${where}: montos que cambian: ${JSON.stringify(changed).slice(0, 200)}`);
}
/** Anota cada valor distinto que muestra un elemento con dinero, desde que existe */
const watchMoney = () => {
  const seen = new Map<Element, string[]>();
  const page = window as unknown as { money: string[][] };
  const look = () => {
    for (const element of document.querySelectorAll('main .ticket-number')) {
      const text = element.textContent ?? '';
      const texts = seen.get(element);
      if (!texts && !text.includes('$')) continue;
      if (!texts) seen.set(element, [text]);
      else if (texts.at(-1) !== text) texts.push(text);
    }
    page.money = Array.from(seen.values());
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
};

/** Textos que no se ven: transparentes, sin tamaño o recortados por un contenedor */
const hiddenTexts = (page: Page) => page.evaluate(() => {
  const texts = Array.from(document.querySelectorAll('main *')).filter((element) => !element.closest('details:not([open]) > :not(summary)') && Array.from(element.childNodes).some((node) => node.nodeType === 3 && node.textContent?.trim()));
  if (texts.length < 20) return ['faltan textos'];
  return texts.filter((element) => {
    const box = element.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return true;
    for (let node: Element | null = element; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.opacity !== '1' || style.visibility !== 'visible') return true;
      if (!/hidden|clip/.test(style.overflowY)) continue;
      const limit = node.getBoundingClientRect();
      if (box.top < limit.top - 1 || box.bottom > limit.bottom + 1) return true;
    }
    return false;
  }).map((element) => element.textContent!.trim().slice(0, 40));
});

/** Título de la escena que se está viendo: el último a la vista, o la foto que está sola en la pantalla */
const sceneTitle = (page: Page) => page.evaluate(() => {
  const titles = Array.from(document.querySelectorAll('main :is(h1, h2, .film-step), main .close-up p')).filter((title) => {
    const box = title.getBoundingClientRect();
    if (box.height === 0 || box.bottom < 0 || box.top > window.innerHeight) return false;
    for (let node: Element | null = title; node; node = node.parentElement) if (Number(getComputedStyle(node).opacity) < 0.5) return false;
    const hit = document.elementFromPoint((box.left + box.right) / 2, Math.min(window.innerHeight - 1, Math.max(0, (box.top + box.bottom) / 2)));
    return title.contains(hit) || Boolean(hit?.contains(title));
  });
  const alone = document.querySelector<HTMLImageElement>('.close-up[data-alone][data-current] img');
  const photo = alone?.getBoundingClientRect();
  if (alone && photo && photo.top < window.innerHeight / 2 && photo.bottom > window.innerHeight / 2) return alone.alt;
  return titles.at(-1)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
});

/** El menú toma los colores de la película solo mientras la tiene detrás */
async function menuTone(page: Page, where: string) {
  const seen = new Set<boolean>();
  await walk(page, async (top) => {
    const look = () => page.evaluate(() => {
      const film = document.querySelector('.film')!.getBoundingClientRect();
      const menu = document.querySelector('.site-bar-ticket')!.getBoundingClientRect();
      const center = (menu.top + menu.bottom) / 2;
      return { behind: film.top <= center && film.bottom >= center, tone: document.querySelector<HTMLElement>('.site')!.dataset.tone };
    });
    let { behind, tone } = await look();
    // El color cambia en el cuadro siguiente al desplazamiento, que tarda más con el equipo ocupado
    for (let wait = 0; wait < 10 && behind !== Boolean(tone); wait += 1) {
      await page.waitForTimeout(100);
      ({ behind, tone } = await look());
    }
    seen.add(behind);
    check(behind === Boolean(tone), `${where}: a ${Math.round(top)} px la película ${behind ? 'está' : 'no está'} detrás del menú y data-tone es ${tone}`);
  });
  check(seen.size === 2, `${where}: el recorrido debía pasar por dentro y por fuera de la película`);
}

/** Recorre la página con Tab: lo enfocado siempre se ve, y se llega a cada escena que tiene algo que enfocar */
async function keyboard(page: Page, where: string) {
  const { left, total } = await page.evaluate(() => {
    const scenes = Array.from(document.querySelectorAll('main > section')).filter((scene) => scene.querySelector('a[href], summary, button'));
    scenes.forEach((scene, index) => scene.setAttribute('data-prueba', String(index)));
    return { left: scenes.length, total: document.querySelectorAll('main :is(a[href], summary, button)').length };
  });
  const reached = new Set<string>();
  await page.locator('.site-header a').first().focus();
  for (let count = 0; count < total + 20; count += 1) {
    await page.keyboard.press('Tab');
    const look = () => page.evaluate(() => {
      const element = document.activeElement!;
      const scene = element.closest('main > section')?.getAttribute('data-prueba') ?? null;
      const { left: x, top, width, height } = element.getClientRects()[0] ?? element.getBoundingClientRect();
      const hit = document.elementFromPoint(x + width / 2, top + height / 2);
      let opacity = 1;
      for (let node: Element | null = element; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
      const seen = top >= 0 && top + height <= window.innerHeight + 1 && opacity > 0.9 && (element.contains(hit) || Boolean(hit?.contains(element)));
      return { scene, seen, opacity, top: Math.round(top), name: element.textContent!.trim().slice(0, 40), end: element.closest('.site-footer') !== null };
    });
    let focus = await look();
    // Lo que aparece al llegar tarda como mucho un segundo
    for (let wait = 0; wait < 8 && !focus.end && focus.scene && !focus.seen; wait += 1) {
      await page.waitForTimeout(150);
      focus = await look();
    }
    if (focus.end) break;
    if (!focus.scene) continue;
    // Se queda a la vista, no solo de paso
    await page.waitForTimeout(200);
    focus = await look();
    check(focus.seen, `${where}: «${focus.name}» recibe el foco sin verse ${JSON.stringify(focus)}`);
    reached.add(focus.scene!);
  }
  check(reached.size === left, `${where}: con Tab se llega a ${reached.size} de ${left} escenas`);
}

type Measure = { lcp: number; element: string; photo: number; cls: number; bytes: number; still: number };

/** Abre la portada en un celular con 4G lento y procesador lento, sin tocar nada */
async function measure(browser: Browser, phone: Phone): Promise<Measure> {
  const context = await browser.newContext(asPhone(phone));
  await context.addInitScript(TSX_HELPER);
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  let bytes = 0;
  session.on('Network.loadingFinished', ({ encodedDataLength }) => { bytes += encodedDataLength; });
  await session.send('Network.enable');
  await session.send('Network.emulateNetworkConditions', SLOW_NETWORK);
  await session.send('Emulation.setCPUThrottlingRate', { rate: SLOW_CPU });
  await page.addInitScript(() => {
    const vitals = { lcp: 0, element: '', photo: 0, cls: 0 };
    (window as unknown as { vitals: typeof vitals }).vitals = vitals;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Array<PerformanceEntry & { element?: Element }>) Object.assign(vitals, { lcp: Math.round(entry.startTime), element: entry.element?.tagName ?? '' });
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Array<PerformanceEntry & { value: number; hadRecentInput: boolean }>) if (!entry.hadRecentInput) vitals.cls += entry.value;
    }).observe({ type: 'layout-shift', buffered: true });
    // Chrome no cuenta como LCP una foto que le parece liviana para la pantalla: se anota aparte cuándo se ve entera
    const look = () => {
      const image = document.querySelector<HTMLImageElement>('main > :first-child img');
      if (!image?.complete || image.naturalWidth === 0) requestAnimationFrame(look);
      else requestAnimationFrame(() => { vitals.photo = Math.round(performance.now()); });
    };
    requestAnimationFrame(look);
  });
  await page.goto(`${BASE}/`, { waitUntil: 'load', timeout: 60000 });
  await moving(page);
  // Hasta que no quede nada por llegar: la espera de Playwright cuenta también lo que se pide después de la carga
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2500);
  const weight = bytes;
  const still = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('main :is([data-pin], [data-sideways])[data-active]')).reduce((sum, scene) => sum + scene.offsetHeight / window.innerHeight - 1, 0));
  const vitals = await page.evaluate(() => ({ ...(window as unknown as { vitals: { lcp: number; element: string; photo: number; cls: number } }).vitals }));
  await context.close();
  return { ...vitals, bytes: weight, still };
}

async function main() {
  check((process.env.DATABASE_URL ?? '').includes('tusuerte_test'), 'DATABASE_URL debe apuntar a la base de pruebas (tusuerte_test)');
  const stored: string[] = [];
  const parked = (await prisma.raffles.findMany({ where: { status: 'active' }, select: { id: true } })).map(({ id }) => id);
  const drawings = await mkdtemp(path.join(tmpdir(), 'portada-'));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', args: ['--no-sandbox'] });
  try {
    const store = async (file: string): Promise<RafflePhoto> => {
      const { bytes, ...info } = await processImage(await readFile(file), {});
      const name = `${randomUUID()}.webp`;
      await mkdir(PRIZES_DIR, { recursive: true });
      await writeFile(path.join(PRIZES_DIR, name), bytes);
      stored.push(name);
      // Lo mismo que hace la subida desde el panel
      await prepareVariants('raffle-prizes', name);
      return { url: `/api/files/raffle-prizes/${name}`, caption: null, ...info };
    };
    const drawn = await makePhotos(drawings);
    const four = (file: string) => Promise.all([file, file, file, file].map(store));
    const photos = { car: await store(drawn.car), phone: await store(drawn.phone), beaches: await four(drawn.beach), grainy: await four(drawn.grainy), wide: await store(drawn.wide), small: await store(drawn.small) };
    await prisma.raffles.updateMany({ where: { id: { in: parked } }, data: { status: 'draft' } });
    await run(browser, photos);
  } finally {
    await browser.close();
    await prisma.raffles.deleteMany({ where: { description: MARK } });
    await prisma.raffles.updateMany({ where: { id: { in: parked } }, data: { status: 'active' } });
    await rm(drawings, { recursive: true, force: true });
    const variants = path.join(UPLOADS_DIR, '.variants', 'raffle-prizes');
    const made = (await readdir(variants).catch(() => [])).filter((file) => stored.some((name) => file.startsWith(name.replace('.webp', ''))));
    await Promise.all([...stored.map((name) => path.join(PRIZES_DIR, name)), ...made.map((file) => path.join(variants, file))].map((file) => rm(file, { force: true })));
  }
}

async function run(browser: Browser, photos: Photos) {
  const errors: string[] = [];
  const open = async (options: BrowserContextOptions = {}) => {
    const context = await browser.newContext({ locale: 'es-EC', ...options });
    await context.addInitScript(TSX_HELPER);
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(`${page.viewportSize()?.width} px → ${error.message.slice(0, 160)}`));
    return page;
  };
  /** Cuadros de la película pedidos por la página, sin contar los que ya se pidieron */
  const watchFrames = (page: Page) => {
    const frames: string[] = [];
    page.on('request', (request) => { if (request.url().includes('/pelicula/')) frames.push(request.url()); });
    return frames;
  };
  const moved = (frames: string[]) => frames.filter((url) => !url.endsWith('/000.webp'));

  const all = situations(photos);
  const find = (name: string) => all.find((situation) => situation.name === name)!;
  const full: Raffle[] = [{ title: 'Galápagos para dos', prize_category: 'travel', pics: withCaptions(photos.beaches), total_winners: 3, min_tickets: 100 }, ...find('varios').raffles.slice(1)];
  const wanted = (name: string) => name.includes(ONLY);

  for (const situation of all.filter(({ name }) => wanted(name))) {
    await setRaffles(situation.raffles);
    for (const viewport of [PHONE, DESKTOP]) {
      const where = `${situation.name} a ${viewport.width} px`;
      const page = await open({ viewport });
      const frames = watchFrames(page);
      await page.addInitScript(watchMoney);
      await goTo(page);
      await always(page, where);
      if (situation.expected.opening === 'film') await filmOpening(page, where, frames);
      else await prizeOpening(page, situation, where);
      await walk(page, async () => {});
      await always(page, `${where}, al final`);
      if (situation.name.startsWith('dinero') || situation.name === 'varios') await moneyIsStill(page, where);
      await page.context().close();
      if (SHOTS) {
        mkdirSync(SHOTS, { recursive: true });
        for (const colorScheme of ['light', 'dark'] as const) {
          const view = await open({ viewport, colorScheme });
          await goTo(view);
          await view.waitForTimeout(1500);
          await view.screenshot({ path: path.join(SHOTS, `${situation.name}-${viewport.width}-${colorScheme}.png`) });
          await view.context().close();
        }
      }
    }
    console.log(`✔ ${situation.name}`);
  }

  for (const viewport of [PHONE, DESKTOP]) {
    const size = `${viewport.width} px`;
    const { height } = viewport;

    if (wanted('foto-borrada')) {
      // Falla la principal y las de cerca: la que tiene texto queda con su color, las demás se quitan
      await setRaffles([{ title: 'Galápagos para dos', prize_category: 'travel', pics: withCaptions([lost(), lost(), lost(), lost()]) }]);
      const page = await open({ viewport });
      await goTo(page);
      const where = `Fotos borradas a ${size}`;
      await always(page, where);
      check(await page.locator('.opening img').count() === 0, `${where}: queda el icono roto`);
      check(await inSight(page, 'h1') && await inSight(page, '.prize-ticket-stub'), `${where}: el título o el botón no se ven`);
      const opening = await page.locator('main > .scene:first-child').evaluate((scene) => ({ tall: scene.getBoundingClientRect().height / window.innerHeight, color: getComputedStyle(scene).backgroundColor }));
      check(opening.tall < 1.01 && opening.color === 'rgb(255, 122, 26)', `${where}: la apertura queda quieta o sin color ${JSON.stringify(opening)}`);
      await walk(page, async () => {});
      await page.waitForTimeout(500);
      const captions = (await page.locator('.close-up').allInnerTexts()).map((text) => text.trim());
      check(captions.join() === 'Tortugas gigantes de cerca,Ocho días junto al mar', `${where}: de cerca queda «${captions.join()}»`);
      check(await page.locator('.close-up img').count() === 0, `${where}: queda una foto rota de cerca`);
      await page.context().close();

      // Sin ningún texto corto no queda nada que mostrar de cerca
      await setRaffles([{ title: 'Galápagos para dos', prize_category: 'travel', pics: [photos.beaches[0], lost(), lost()] }]);
      const bare = await open({ viewport });
      await goTo(bare);
      await walk(bare, async () => {});
      await bare.waitForTimeout(500);
      check(await bare.locator('.close-up').count() === 0, `${where}: quedan pantallas vacías`);
      check((await bare.locator('.scene:has(.close-ups)').boundingBox()) === null, `${where}: queda la escena vacía de cerca`);
      await always(bare, where);
      await bare.context().close();

      // Las demás aperturas: siguen el título, el monto y el botón, sin icono roto ni pantalla quieta
      const { title: cash, ...money } = { title: 'Dinero con foto', prize_category: 'cash', cash_amount: 2500, total_winners: 4 };
      for (const [raffle, opening, text] of [
        [{ title: 'Auto blanco', prize_category: 'vehicles', pics: [{ ...lost(), transparent: true }] }, 'side', '$5'],
        [{ title: 'Teléfono nuevo', prize_category: 'electronics', pics: [{ ...lost(), transparent: true }] }, 'float', '$5'],
        [{ title: cash, ...money, pics: [lost()] }, 'amount', '$2.500'],
        [{ title: cash, ...money, pics: [{ ...lost(), transparent: true }] }, 'amount', 'para cada ganador'],
      ] as const) {
        await setRaffles([{ ...raffle, pics: [...raffle.pics] }]);
        const other = await open({ viewport });
        await goTo(other);
        const place = `«${raffle.title}» con la foto borrada a ${size}`;
        const scene = other.locator('main > .scene:first-child');
        await always(other, place);
        check(await scene.locator('.opening').getAttribute('data-opening') === opening, `${place}: no abre como «${opening}»`);
        check(await scene.locator('img').count() === 0, `${place}: queda el icono roto`);
        check((await scene.innerText()).includes(text), `${place}: falta «${text}»`);
        check(await inSight(other, 'h1') && await inSight(other, '.prize-ticket-body') && await inSight(other, '.prize-ticket-stub'), `${place}: el título, el precio o el botón no se ven`);
        check((await cutWords(other, 'h1')).length === 0, `${place}: palabras cortadas en el título`);
        check(await scene.evaluate((element) => element.getBoundingClientRect().height / window.innerHeight) < 1.01, `${place}: la apertura se queda quieta sin foto`);
        if (SHOTS) {
          mkdirSync(SHOTS, { recursive: true });
          await other.screenshot({ path: path.join(SHOTS, `foto-borrada-${opening}-${raffle.pics[0].transparent ? 'sin-fondo-' : ''}${viewport.width}.png`) });
        }
        await other.context().close();
      }
      console.log(`✔ ${size}: archivo de la foto borrado`);
    }

    if (wanted('sin-movimiento')) {
      for (const [name, raffles] of [['con sorteos', full], ['sin sorteos', []]] as const) {
        await setRaffles([...raffles]);
        for (const [mode, options] of [['movimiento reducido', { reducedMotion: 'reduce' }], ['sin JavaScript', { javaScriptEnabled: false }]] as const) {
          const where = `${name}, ${mode}, a ${size}`;
          const page = await open({ viewport, ...options });
          await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
          await always(page, where);
          const hidden = await hiddenTexts(page);
          check(hidden.length === 0, `${where}: textos que no se ven: ${hidden.join(' | ')}`);
          check(await inSight(page, raffles.length > 0 ? '.prize-ticket-stub' : 'h1'), `${where}: la primera pantalla no muestra lo principal`);
          await walk(page, async () => {});
          await page.waitForLoadState('networkidle');
          const pending = await page.locator('main img').evaluateAll((images) => (images as HTMLImageElement[]).filter((image) => !image.complete || image.naturalWidth === 0).length);
          check(pending === 0, `${where}: ${pending} fotos no se cargaron`);
          await page.context().close();
        }
      }
      console.log(`✔ ${size}: movimiento reducido y sin JavaScript`);
    }

    if (wanted('pelicula')) {
      // En medio de la página: los cuadros se piden cuando falta menos de una pantalla para verla
      await setRaffles(full);
      const page = await open({ viewport });
      const frames = watchFrames(page);
      await goTo(page);
      const start = () => page.locator('.film').evaluate((film) => film.getBoundingClientRect().top + window.scrollY);
      for (const screens of [100, 3, 2.2]) {
        await scrollTo(page, Math.max(0, await start() - screens * height));
        await page.waitForTimeout(500);
      }
      check(moved(frames).length === 0, `${size}: la película se descarga ${moved(frames).length} cuadros antes de estar cerca`);
      await scrollTo(page, await start() - 1.5 * height);
      await page.waitForTimeout(1000);
      check(moved(frames).length > 0, `${size}: la película no se descarga al acercarse`);
      await menuTone(page, `${size}, con sorteos`);
      await page.context().close();

      // Al abrir la portada: con el primer desplazamiento, o al enfocar algo de ella
      await setRaffles([]);
      for (const [name, act] of [['bajar', (view: Page) => view.mouse.wheel(0, 200)], ['enfocar', (view: Page) => view.locator('.film .site-cta').focus()]] as const) {
        const view = await open({ viewport });
        const asked = watchFrames(view);
        await goTo(view);
        await view.waitForTimeout(1200);
        check(moved(asked).length === 0, `${size}: sin tocar nada se piden ${moved(asked).length} cuadros`);
        await act(view);
        await view.waitForTimeout(1000);
        check(moved(asked).length > 0, `${size}: al ${name} no se descarga la película`);
        if (name === 'bajar') await menuTone(view, `${size}, sin sorteos`);
        await view.context().close();
      }
      console.log(`✔ ${size}: descarga de la película y colores del menú`);
    }

    if (wanted('teclado')) {
      for (const [name, raffles] of [['con sorteos', full], ['sin sorteos', []]] as const) {
        await setRaffles([...raffles]);
        const page = await open({ viewport });
        await goTo(page);
        await keyboard(page, `${size}, ${name}`);
        await page.context().close();
      }
      console.log(`✔ ${size}: el foco del teclado siempre se ve`);
    }

    if (wanted('volver')) {
      for (const [name, raffles] of [['con sorteos', full], ['sin sorteos', []]] as const) {
        await setRaffles([...raffles]);
        const page = await open({ viewport });
        await goTo(page);
        const places = raffles.length > 0 ? ['.close-ups', '.numbers', '.film', '.more-raffles', '#transparencia'] : ['.film', '#transparencia', '#preguntas'];
        for (const place of places) {
          const where = `${size}, ${name}, en ${place}`;
          await goTo(page);
          // Con las fotos ya pedidas, para medir en su sitio
          await scrollTo(page, 10);
          await page.waitForTimeout(300);
          await page.locator(place).evaluate((element) => {
            const scene = element.closest('main > section')!;
            const { top, height: tall } = scene.getBoundingClientRect();
            // A media escena quieta; las demás, con su título arriba
            window.scrollTo({ top: top + window.scrollY + (tall > window.innerHeight * 1.9 && scene.matches('[data-pin], .film') ? (tall - window.innerHeight) * 0.5 : 0), behavior: 'instant' });
          });
          await page.waitForTimeout(700);
          const before = await sceneTitle(page);
          check(before, `${where}: no hay título a la vista`);
          await page.reload();
          await moving(page);
          await page.waitForTimeout(500);
          check(await sceneTitle(page) === before, `${where}: al recargar se ve «${await sceneTitle(page)}» y no «${before}»`);
          await page.evaluate(() => document.querySelector<HTMLAnchorElement>('.site-footer a[href="/ayuda"]')!.click());
          await page.waitForURL(`${BASE}/ayuda`);
          await moving(page).catch(() => undefined);
          await page.goBack();
          await page.waitForURL(`${BASE}/`);
          await moving(page);
          await page.waitForTimeout(500);
          check(await sceneTitle(page) === before, `${where}: al volver atrás se ve «${await sceneTitle(page)}» y no «${before}»`);
        }

        // «Cómo funciona»: con la dirección directa, desde otra página y desde la misma
        const step = raffles.length > 0 ? 'Cómo funciona' : 'Pagas por transferencia o QR';
        const arrives = async (how: string) => {
          await page.waitForTimeout(1500);
          check(await sceneTitle(page) === step, `${size}, ${name}: al llegar a #como-funciona ${how} se ve «${await sceneTitle(page)}»`);
        };
        const clickMenu = async () => {
          if (viewport === PHONE) await page.getByRole('button', { name: 'Abrir menú' }).click();
          await page.locator('.site-header nav:visible').getByRole('link', { name: 'Cómo funciona' }).click();
        };
        await page.goto('about:blank');
        await goTo(page, '#como-funciona');
        await arrives('con la dirección directa');
        await page.goto(`${BASE}/ayuda`);
        await page.waitForSelector('.site[data-motion="on"]', { state: 'attached' });
        await clickMenu();
        await page.waitForURL(/#como-funciona$/);
        await moving(page);
        await arrives('desde otra página');
        await goTo(page);
        await clickMenu();
        await arrives('desde la misma página');
        await page.context().close();
      }
      console.log(`✔ ${size}: recargar, volver atrás y #como-funciona`);
    }
  }
  if (wanted('sin-programas')) {
    // Si los archivos de JavaScript se bloquean o no llegan, las fotos y los textos se ven igual
    await setRaffles(full);
    for (const viewport of [PHONE, DESKTOP]) {
      const where = `Sin los archivos de JavaScript a ${viewport.width} px`;
      const page = await open({ viewport });
      await page.route('**/_next/static/chunks/**', (route) => route.abort());
      await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
      check(await page.locator('.site[data-motion="on"]').count() === 0, `${where}: algo se cargó igual`);
      await always(page, where);
      const hidden = await hiddenTexts(page);
      check(hidden.length === 0, `${where}: textos que no se ven: ${hidden.join(' | ')}`);
      await walk(page, async () => {});
      const missing = () => page.locator('main img').evaluateAll((images) => (images as HTMLImageElement[]).filter((image) => !image.complete || image.naturalWidth === 0 || image.getBoundingClientRect().height < 1).map((image) => image.currentSrc || image.src));
      for (let wait = 0; wait < 20 && (await missing()).length > 0; wait += 1) await page.waitForTimeout(250);
      check((await missing()).length === 0, `${where}: fotos que no se ven: ${(await missing()).join(' | ')}`);
      await page.context().close();
    }
    console.log('✔ si JavaScript no llega, todo se ve igual');
  }

  if (wanted('nitidez')) {
    // En el celular la foto empieza liviana y se vuelve nítida en el mismo lugar; las de cerca esperan a que la persona baje
    const look = (page: Page) => page.locator('.opening img').evaluate((image: HTMLImageElement) => {
      const { x, y, width, height } = image.getBoundingClientRect();
      const pixels = Number(new URL(image.currentSrc).searchParams.get('w'));
      return { pixels, box: [x, y, width, height].map(Math.round).join(), loaded: image.complete && image.naturalWidth > 0, needed: Math.round(width * window.devicePixelRatio) };
    });
    /** Con el archivo más grande que se sirve ya no se puede pedir más */
    const enough = ({ pixels, needed }: { pixels: number; needed: number }) => pixels >= Math.min(needed, IMAGE_WIDTHS.at(-1)!);
    const visit = async (options: BrowserContextOptions) => {
      const page = await open(options);
      const asked: string[] = [];
      page.on('request', (request) => { if (request.url().includes('/api/files/')) asked.push(request.url()); });
      return { page, asked, places: () => new Set(asked.map((url) => new URL(url).pathname)).size };
    };

    for (const phone of [...PHONES, { width: 360, height: 800, density: 2 }]) {
      for (const arrives of [true, false]) {
        await setRaffles(full);
        const where = `Foto a ${phone.width}x${phone.height} con densidad ${phone.density}${arrives ? '' : ', si la nítida no llega'}`;
        const { page, asked, places } = await visit(asPhone(phone));
        let release = () => {};
        const wait = new Promise<void>((resolve) => { release = resolve; });
        await page.route(/w=(1600|2400)/, async (route) => { await wait; await (arrives ? route.continue() : route.abort()); });
        await goTo(page);
        await page.waitForFunction(() => document.querySelector<HTMLImageElement>('.opening img')?.complete);
        const light = await look(page);
        check(light.loaded && light.pixels === 960, `${where}: no empieza liviana ${JSON.stringify(light)}`);
        // Puntos de la foto por cada punto de la pantalla: quieta y en su marco, la mitad en un celular de gama media y un tercio en los más densos
        check(light.pixels / light.needed >= (phone.density <= 2.6 ? 0.45 : 0.3), `${where}: la liviana se ve borrosa ${JSON.stringify(light)}`);
        await page.waitForTimeout(1000);
        check(asked.length === 1, `${where}: sin tocar nada se piden ${asked.length} archivos`);
        // El primer toque, sin moverse todavía, ya pide la nítida
        await page.touchscreen.tap(phone.width / 2, 120);
        release();
        // La primera vez el servidor tiene que crear la versión grande
        if (arrives) await page.waitForFunction(() => !document.querySelector<HTMLImageElement>('.opening img')!.currentSrc.endsWith('w=960'), undefined, { timeout: 10000 }).catch(() => undefined);
        await page.waitForTimeout(500);
        const end = await look(page);
        check(end.loaded && end.box === light.box && (arrives ? enough(end) : end.pixels === 960), `${where}: al llegar la nítida ${JSON.stringify({ light, end })}`);
        await scrollTo(page, phone.height);
        await page.waitForTimeout(800);
        check(await page.locator('.opening img').evaluate((image) => { const box = image.getBoundingClientRect(); return box.left <= 0 && box.right >= window.innerWidth && Math.abs(box.height - window.innerHeight) < 2; }), `${where}: al bajar no llena la pantalla`);
        const open = await look(page);
        if (arrives) check(enough(open), `${where}: abierta le falta nitidez ${JSON.stringify(open)}`);
        await scrollTo(page, 2 * phone.height);
        await page.waitForTimeout(800);
        check(places() === 4, `${where}: al bajar se piden ${places()} fotos y no 4`);
        check(asked.length === new Set(asked).size, `${where}: se pide dos veces el mismo archivo`);
        await page.context().close();
      }
    }

    // Una foto que ya es chica no tiene otra más nítida: se pide una sola vez
    await setRaffles([{ title: 'Galápagos para dos', prize_category: 'travel', pics: [photos.small] }]);
    const small = await visit(asPhone(PHONES[0]));
    await goTo(small.page);
    await small.page.waitForTimeout(1500);
    check(small.asked.length === 1, `Una foto de ${photos.small.width} px se pide ${small.asked.length} veces`);
    await small.page.context().close();

    // Sin JavaScript nada la cambia después: llega nítida desde el principio
    await setRaffles(full);
    for (const phone of PHONES) {
      const still = await visit({ ...asPhone(phone), javaScriptEnabled: false });
      await still.page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
      const photo = await look(still.page);
      check(photo.loaded && enough(photo), `Sin JavaScript a ${phone.width} px la foto queda sin nitidez ${JSON.stringify(photo)}`);
      const main = still.asked.filter((url) => url.includes(photos.beaches[0].url));
      check(main.length === 1, `Sin JavaScript a ${phone.width} px la foto principal se pide ${main.length} veces`);
      await still.page.context().close();
    }
    console.log('✔ la foto empieza liviana y se vuelve nítida sin moverse');
  }
  check(errors.length === 0, `Errores de JavaScript: ${errors.join(' | ')}`);

  if (wanted('velocidad')) {
    const problems: string[] = [];
    const heavy: Raffle[] = [{ ...full[0], pics: withCaptions(photos.grainy) }, ...full.slice(1)];
    const cases: Array<[string, Raffle[], Phone]> = [
      ...PHONES.map((phone): [string, Raffle[], Phone] => ['con sorteos', heavy, phone]),
      ['foto muy ancha', [{ ...full[0], pics: [photos.wide] }], PHONES[0]],
      ['foto sin fondo', [{ title: 'Auto blanco', prize_category: 'vehicles', pics: [photos.car] }], PHONES[2]],
      ['sin sorteos', [], PHONES[0]],
    ];
    for (const [name, raffles, phone] of cases) {
      await setRaffles(raffles);
      const where = `${name} a ${phone.width}x${phone.height} con densidad ${phone.density}`;
      // Cada visita cuenta, también la primera después de subir las fotos
      for (let turn = 1; turn <= 3; turn += 1) {
        const { lcp, element, photo, cls, bytes, still } = await measure(browser, phone);
        console.log(`  ${where}, ${turn}: LCP ${lcp} ms (${element}), foto entera ${photo} ms, CLS ${cls.toFixed(4)}, ${Math.round(bytes / 1024)} KB antes de bajar, ${still.toFixed(2)} pantallas quietas`);
        if (lcp >= LIMITS.lcp) problems.push(`${where}: LCP ${lcp} ms`);
        if (photo === 0 || photo >= LIMITS.lcp) problems.push(`${where}: la foto principal se ve entera a los ${photo} ms`);
        if (cls >= LIMITS.cls) problems.push(`${where}: CLS ${cls.toFixed(3)}`);
        if (bytes >= LIMITS.bytes) problems.push(`${where}: ${Math.round(bytes / 1024)} KB antes de bajar`);
        if (still > LIMITS.stillScreens + 0.01) problems.push(`${where}: ${still.toFixed(2)} pantallas quietas`);
      }
    }
    check(problems.length === 0, `Fuera de los límites: ${problems.join(' | ')}`);
    console.log('✔ peso, velocidad y tramos quietos');
  }
  console.log('Portada correcta');
}

main()
  .catch((error) => {
    console.error('FALLO:', error.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect())
  .then(() => process.exit());
