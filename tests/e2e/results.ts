/**
 * Resultados y sorteo en vivo en un navegador real: quién ganó, con qué boleto y cómo repetir el cálculo.
 * Los sorteos se cierran y se realizan con las mismas funciones del sistema.
 *
 *   DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 \
 *     node --conditions=react-server --import tsx tests/e2e/results.ts
 *
 * VACÍA los sorteos de la base de PRUEBAS: hace falta para ver la página sin resultados.
 */
import { randomUUID } from 'node:crypto';
import { chromium, type Page } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
if (!/test/.test(new URL(process.env.DATABASE_URL ?? 'postgresql://x/x').pathname)) {
  console.error('DATABASE_URL debe apuntar a una base de pruebas (su nombre debe contener "test").');
  process.exit(1);
}

const MINUTE = 60_000;
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1366, height: 768 };
const inMs = (ms: number) => new Date(Date.now() + ms);

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function main() {
  const { prisma } = await import('../../src/lib/db');
  const { SYSTEM_ACTOR } = await import('../../src/lib/audit');
  const { createRaffleEntries } = await import('../../src/lib/raffle/entries');
  const { closeRaffle, executeRaffleDraw } = await import('../../src/lib/raffle/raffle-algorithm');
  const { forfeitPrize } = await import('../../src/lib/raffle/winners');

  // Un sorteo con boletos no se puede borrar: se vacían juntos el sorteo y lo que depende de él
  await prisma.$executeRawUnsafe('TRUNCATE raffles CASCADE');

  const createPerson = async (full_name: string) => {
    const id = randomUUID();
    const email = `resultados-${id.slice(0, 8)}@test.local`;
    await prisma.users.create({
      data: { id, email, password_hash: 'sin-acceso', profile: { create: { full_name, id_number: id.slice(0, 13), phone_number: '0999999999', email, address: 'Quito' } } },
    });
    return id;
  };
  const SURNAMES = /Zambrano|Loor|Cedeño|Quishpe|Andrade|Villacís/;
  const people = await Promise.all(['María Zambrano Loor', 'José Cedeño Andrade', 'Rosa Quishpe Villacís'].map(createPerson));

  type Options = { title: string; winners?: number; draw?: Date; state?: 'active' | 'closed' | 'drawn' };
  const createRaffle = async ({ title, winners = 1, draw = inMs(-MINUTE), state = 'drawn' }: Options) => {
    const raffle = await prisma.raffles.create({
      data: {
        title, prize_description: 'Bicicleta de montaña', prize_category: 'sports', status: 'active', entry_mode: 'tickets_only', total_winners: winners, draw_algorithm: 'sha256-v2',
        ticket_price: 2, claim_days: 7, start_date: inMs(-600 * MINUTE), end_date: inMs(-120 * MINUTE), draw_date: draw,
      },
    });
    for (const userId of people) {
      await prisma.$transaction((tx) => createRaffleEntries(tx, { raffleId: raffle.id, userId, entrySource: 'manual_purchase', count: 4 }));
    }
    if (state !== 'active') await prisma.$transaction((tx) => closeRaffle(tx, raffle.id, SYSTEM_ACTOR, inMs(-90 * MINUTE)));
    if (state === 'drawn') await executeRaffleDraw(raffle.id, SYSTEM_ACTOR);
    return raffle.id;
  };
  const standing = async (raffleId: string) => {
    const winners = await prisma.winners.findMany({ where: { raffle_id: raffleId, status: { not: 'forfeited' } }, orderBy: { prize_position: 'asc' }, include: { raffle_entries: true } });
    return winners.map((winner) => ({ id: winner.id, ticket: winner.raffle_entries!.ticket_number }));
  };

  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', args: ['--no-sandbox'] });
  const errors: string[] = [];
  const open = async (options: Parameters<typeof browser.newContext>[0] = {}) => {
    const context = await browser.newContext({ locale: 'es-EC', viewport: DESKTOP, ...options });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    page.on('pageerror', (error) => errors.push(`${page.url()} → ${error.message.slice(0, 100)}`));
    return page;
  };
  const numbers = (page: Page) => page.locator('main .ticket-number:visible').allInnerTexts();
  /** Lo que llega del servidor y lo que queda en la página: ninguno puede llevar un apellido */
  const checkPrivacy = async (page: Page, path: string) => {
    const html = await (await page.request.get(`${BASE}${path}`)).text();
    for (const [where, text] of [['el HTML', html], ['la página', await page.content()]]) {
      const found = SURNAMES.exec(text);
      assert(!found, `${path}: ${where} contiene el apellido ${found?.[0]}`);
    }
  };
  const checkFits = async (page: Page, label: string) => {
    const result = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      const outside = Array.from(document.querySelectorAll('main .ticket-number')).filter((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const { left, right } = range.getBoundingClientRect();
        return left < -1 || right > width + 1;
      });
      // Un título más ancho que su columna pisa lo que tiene al lado aunque quepa en la pantalla
      for (const heading of document.querySelectorAll('main :is(h1, h2, h3)')) {
        const range = document.createRange();
        range.selectNodeContents(heading);
        if (range.getBoundingClientRect().right > heading.getBoundingClientRect().right + 1) outside.push(heading);
      }
      return { scroll: document.documentElement.scrollWidth <= width + 1, outside: outside.map((element) => element.textContent) };
    });
    assert(result.scroll && result.outside.length === 0, `${label}: desborda a lo ancho (${result.outside.join(', ')})`);
  };

  try {
    const page = await open();

    // 1. Sin resultados
    await page.goto(`${BASE}/resultados`);
    await page.getByText('Aún no se ha realizado ningún sorteo').waitFor();
    await page.locator('main').getByRole('link', { name: 'Ver sorteos abiertos' }).click();
    await page.waitForURL(`${BASE}/sorteos`);
    console.log('✔ sin resultados hay salida a Sorteos');

    // 2. Un ganador: en la lista, en el detalle y al repetir el cálculo
    const single = await createRaffle({ title: 'Bicicleta con un ganador' });
    const [{ ticket }] = await standing(single);
    await page.goto(`${BASE}/resultados`);
    assert((await numbers(page)).includes(ticket), 'El boleto ganador se ve en la lista');
    await checkPrivacy(page, '/resultados');
    await page.getByRole('link', { name: 'Repetir el cálculo de Bicicleta con un ganador' }).click();
    await page.waitForURL(`${BASE}/resultados/${single}`);
    await page.getByRole('heading', { level: 1, name: 'Bicicleta con un ganador' }).waitFor();
    assert((await numbers(page)).includes(ticket), 'El boleto ganador se ve en el detalle');
    assert(/(María Z|José C|Rosa Q)\./.test(await page.locator('main').innerText()), 'El nombre sale abreviado');
    await checkPrivacy(page, `/resultados/${single}`);
    await page.getByRole('button', { name: 'Verificar en mi navegador' }).click();
    await page.getByText('Resultado verificado').waitFor();
    await page.getByText(`Tu navegador obtuvo los mismos boletos: ${ticket}.`).waitFor();
    console.log('✔ un ganador: lista, detalle, nombre abreviado y cálculo repetido');

    // 3. Varios ganadores
    const several = await createRaffle({ title: 'Bicicleta con tres ganadores', winners: 3 });
    const tickets = (await standing(several)).map((winner) => winner.ticket);
    for (const path of ['/resultados', `/resultados/${several}`, `/sorteos/${several}/en-vivo`]) {
      await page.goto(BASE + path);
      const shown = await numbers(page);
      assert(tickets.length === 3 && tickets.every((number) => shown.includes(number)), `${path}: se ven los tres boletos (${shown})`);
      await checkPrivacy(page, path);
    }
    console.log('✔ con más de un ganador se ven todos');

    for (const width of [900, 1100, 1200, 1280, 1366]) {
      await page.setViewportSize({ width, height: 768 });
      await page.goto(`${BASE}/resultados/${several}`);
      await checkFits(page, `El recorrido a ${width} px`);
    }
    await page.setViewportSize(DESKTOP);

    // Un puesto desierto entre varios: los demás conservan su lugar
    const vacant = await createRaffle({ title: 'Bicicleta con un puesto desierto', winners: 3 });
    await prisma.winners.updateMany({ where: { raffle_id: vacant, prize_position: 2 }, data: { status: 'forfeited', forfeit_reason: 'declined', forfeited_at: new Date() } });
    for (const path of ['/resultados', `/resultados/${vacant}`, `/sorteos/${vacant}/en-vivo`]) {
      await page.goto(BASE + path);
      const scope = path === '/resultados' ? page.locator('article', { hasText: 'Bicicleta con un puesto desierto' }) : page.locator('main');
      const text = await scope.innerText();
      const places = ['1.º lugar', '2.º lugar', '3.º lugar'].map((place) => text.indexOf(place));
      assert(places.every((at, index) => at >= 0 && (index === 0 || at > places[index - 1])), `${path}: se ven los tres puestos en orden (${places})`);
      assert(/Desierto/.test(text), `${path}: se dice cuál quedó desierto`);
    }
    // Con menos boletos que premios, el puesto que nunca tuvo ganador también se dice
    await prisma.winners.deleteMany({ where: { raffle_id: vacant, prize_position: 3 } });
    await page.goto(`${BASE}/resultados`);
    const listed = await page.locator('article', { hasText: 'Bicicleta con un puesto desierto' }).innerText();
    assert(/3\.º lugar/.test(listed) && listed.match(/Desierto/g)?.length === 2, 'La lista omite el puesto que no tuvo ganador');
    console.log('✔ un puesto desierto entre varios');

    // 4. Plazo vencido: el suplente y quien perdió el puesto
    const replaced = await createRaffle({ title: 'Bicicleta con suplente' });
    const [lost] = await standing(replaced);
    await prisma.winners.update({ where: { id: lost.id }, data: { claim_deadline: inMs(-MINUTE) } });
    await page.goto(`${BASE}/sorteos/${replaced}/en-vivo`);
    assert((await numbers(page)).includes(lost.ticket), 'En vivo se ve el primer ganador');
    await forfeitPrize(lost.id, { reason: 'no_response', actor: SYSTEM_ACTOR, now: new Date() });
    const [substitute] = await standing(replaced);
    // Una respuesta casi simultánea a la página no se tiene en cuenta: puede ser anterior
    await page.waitForTimeout(2100);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.locator('main .ticket-number', { hasText: substitute.ticket }).waitFor();
    assert(!(await numbers(page)).includes(lost.ticket), 'La página que quedó abierta cambia al suplente');
    await page.goto(`${BASE}/resultados/${replaced}`);
    await page.getByText('No respondió en el plazo').waitFor();
    assert((await numbers(page)).includes(substitute.ticket), 'El detalle muestra al suplente');
    await page.getByRole('button', { name: 'Verificar en mi navegador' }).click();
    await page.getByText('Resultado verificado').waitFor();
    console.log('✔ suplente después de un plazo vencido');

    // Quien perdió el puesto no vuelve con otro boleto: el salto se explica y el navegador lo comprueba
    let jumped = '';
    while (!jumped) {
      // No siempre toca un salto: si las tres personas salen seguidas, se prueba con otro sorteo
      const id = await createRaffle({ title: 'Bicicleta con saltos' });
      for (let [holder] = await standing(id); holder && !jumped; [holder] = await standing(id)) {
        await forfeitPrize(holder.id, { reason: 'declined', actor: SYSTEM_ACTOR, now: new Date() });
        if ((await prisma.winners.count({ where: { raffle_id: id, skipped_tickets: { isEmpty: false } } })) > 0) jumped = id;
      }
    }
    for (const [name, options] of [['390', { viewport: { width: 390, height: 844 } }], ['1366-oscuro', { colorScheme: 'dark' }]] as const) {
      const visitor = await open(options);
      await visitor.goto(`${BASE}/resultados/${jumped}`, { waitUntil: 'networkidle' });
      await visitor.getByText('de alguien que ya perdió este puesto').first().scrollIntoViewIfNeeded();
      await visitor.waitForTimeout(1500);
      if (process.env.SCREENSHOTS_DIR) await visitor.locator('.draw-order').screenshot({ path: `${process.env.SCREENSHOTS_DIR}/suplente-saltos-${name}.png` });
      await visitor.getByRole('button', { name: 'Verificar en mi navegador' }).click();
      await visitor.getByText('Resultado verificado').waitFor();
      await visitor.context().close();
    }
    console.log('✔ quien perdió el puesto queda excluido y el salto se publica');

    // 5. Vencido sin sortear, también cuando el cierre no corrió
    for (const state of ['active', 'closed'] as const) {
      const overdue = await createRaffle({ title: `Bicicleta vencida ${state}`, state });
      await page.goto(`${BASE}/sorteos/${overdue}/en-vivo`);
      await page.locator('main').getByText('Resultado pendiente', { exact: true }).waitFor();
      assert((await page.getByRole('timer').count()) === 0, 'Un vencido no muestra cuenta regresiva');
      assert(!/-\d/.test(await page.locator('main').innerText()), 'Un vencido no muestra números negativos');
      if (state === 'closed') {
        await page.goto(`${BASE}/resultados/${overdue}`);
        await page.locator('main').getByText('Resultado pendiente', { exact: true }).waitFor();
      }
    }
    console.log('✔ vencido sin sortear: «Resultado pendiente»');

    // 6. En pausa y cancelado: sin cuenta regresiva
    const stopped = await createRaffle({ title: 'Bicicleta detenida', state: 'closed', draw: inMs(60 * MINUTE) });
    await page.goto(`${BASE}/sorteos/${stopped}/en-vivo`);
    await page.getByRole('timer').waitFor();
    await prisma.raffles.update({ where: { id: stopped }, data: { automation_paused_at: new Date() } });
    await page.reload();
    await page.locator('main').getByText('En pausa', { exact: true }).waitFor();
    assert((await page.getByRole('timer').count()) === 0, 'En pausa no hay cuenta regresiva');
    await page.goto(`${BASE}/resultados/${stopped}`);
    await page.locator('main').getByText('En pausa', { exact: true }).waitFor();
    await prisma.raffles.update({ where: { id: stopped }, data: { automation_paused_at: null, status: 'canceled' } });
    await page.goto(`${BASE}/sorteos/${stopped}/en-vivo`);
    await page.locator('main').getByText('Sorteo cancelado', { exact: true }).waitFor();
    assert((await page.getByRole('timer').count()) === 0, 'Cancelado no tiene cuenta regresiva');
    console.log('✔ en pausa y cancelado');

    // 7. El momento del sorteo: sin números de relleno, con cortes de conexión y sin repetir avisos
    const live = await createRaffle({ title: 'Bicicleta en directo', state: 'closed', draw: inMs(12_000) });
    await page.goto(`${BASE}/sorteos/${live}/en-vivo`);
    await page.getByRole('timer').waitFor();
    await page.evaluate(() => {
      const seen = new Set<string>();
      const spoken: string[] = [];
      Object.assign(window, { seen, spoken });
      new MutationObserver((records) => {
        for (const element of document.querySelectorAll('main .ticket-number')) if (/\d{4,}/.test(element.textContent ?? '')) seen.add(element.textContent!);
        for (const { target } of records) {
          const region = (target instanceof Element ? target : target.parentElement)?.closest('[aria-live], [role=status], [role=alert]');
          if (region?.textContent) spoken.push(region.textContent);
        }
      }).observe(document.querySelector('main')!, { subtree: true, childList: true, characterData: true });
    });
    await page.context().setOffline(true);
    await page.locator('main').getByText('Reconectando', { exact: true }).waitFor();
    await page.locator('main').getByText('Resultado pendiente', { exact: true }).waitFor({ timeout: 20_000 });
    await page.context().setOffline(false);
    await page.locator('main').getByText('Reconectando', { exact: true }).waitFor({ state: 'detached' });
    await page.waitForTimeout(7000);
    await executeRaffleDraw(live, SYSTEM_ACTOR);
    await page.getByRole('link', { name: 'Verificar el resultado' }).waitFor();
    await page.waitForTimeout(4000);
    const [won] = await standing(live);
    const { seen, spoken } = await page.evaluate(() => {
      const watched = window as unknown as { seen: Set<string>; spoken: string[] };
      return { seen: [...watched.seen], spoken: watched.spoken };
    });
    assert(seen.length === 1 && seen[0] === won.ticket, `Solo aparece el número ganador, nunca otro (${seen})`);
    const pending = spoken.filter((text) => text.includes('Resultado pendiente'));
    const result = spoken.filter((text) => text.includes(won.ticket));
    assert(pending.length === 1 && result.length === 1, `Cada cambio se anuncia una sola vez (${JSON.stringify(spoken)})`);
    await checkPrivacy(page, `/sorteos/${live}/en-vivo`);
    console.log('✔ sorteo visto en directo, con un corte de conexión');

    // 7b. Pestaña oculta durante una consulta, respuestas lentas y datos viejos
    const watch = await createRaffle({ title: 'Bicicleta vigilada', state: 'closed', draw: inMs(60 * MINUTE) });
    const watchPath = `/sorteos/${watch}/en-vivo`;
    const api = `**/api/sorteos/${watch}/estado`;
    const hide = (target: Page, hidden: boolean) =>
      target.evaluate((value) => {
        Object.defineProperty(document, 'hidden', { configurable: true, value });
        document.dispatchEvent(new Event('visibilitychange'));
      }, hidden);
    const connectionAlerts = (target: Page) =>
      target.evaluate(() => {
        const alerts: string[] = [];
        Object.assign(window, { alerts });
        new MutationObserver(() => {
          const text = document.querySelector('main')!.textContent ?? '';
          if (/Perdimos la conexión/.test(text)) alerts.push(text);
        }).observe(document.querySelector('main')!, { subtree: true, childList: true, characterData: true });
      });
    const hidden = await open();
    let asked = 0;
    await hidden.route(api, async (route) => {
      asked += 1;
      await new Promise((resolve) => setTimeout(resolve, 3000));
      await route.continue().catch(() => undefined);
    });
    const inFlight = hidden.waitForRequest(api);
    await hidden.goto(BASE + watchPath);
    await connectionAlerts(hidden);
    await inFlight;
    await hide(hidden, true);
    await hidden.waitForTimeout(800);
    assert((await hidden.evaluate(() => (window as unknown as { alerts: string[] }).alerts.length)) === 0, 'Ocultar la pestaña durante una consulta no es una conexión perdida');
    const before = asked;
    await hide(hidden, false);
    await hidden.waitForTimeout(300);
    assert(asked > before, 'Al volver a la pestaña consulta de inmediato');
    console.log('✔ ocultar la pestaña durante una consulta');

    // La API reutiliza un segundo la misma respuesta: una anterior a la página no la deshace, ni con eventos que adelanten la consulta
    const fresh = await open();
    const older = await (await fresh.request.get(`${BASE}/api/sorteos/${watch}/estado`)).json();
    await prisma.raffles.update({ where: { id: watch }, data: { automation_paused_at: new Date() } });
    let reused = 0;
    let reuseUntil = Infinity;
    await fresh.route(api, async (route) => {
      if (Date.now() > reuseUntil) return route.continue();
      reused += 1;
      await route.fulfill({ json: { ...older, serverNow: new Date().toISOString() } });
    });
    await fresh.addInitScript(() => {
      let turns = 0;
      const nudge = setInterval(() => {
        turns += 1;
        if (turns > 20) clearInterval(nudge);
        window.dispatchEvent(new Event('online'));
        document.dispatchEvent(new Event('visibilitychange'));
        if (document.querySelector('[role=timer]')) Object.assign(window, { undone: true });
      }, 50);
    });
    void fresh.waitForResponse((response) => response.url() === BASE + watchPath).then(() => { reuseUntil = Date.now() + 1000; });
    await fresh.goto(BASE + watchPath);
    await fresh.waitForTimeout(1500);
    assert(reused > 0, 'Los eventos consultan enseguida');
    assert(!(await fresh.evaluate(() => 'undone' in window)), 'Una respuesta anterior a la página no deshace lo que ya se ve');
    await prisma.raffles.update({ where: { id: watch }, data: { automation_paused_at: null } });
    await fresh.waitForTimeout(1000);
    await fresh.evaluate(() => window.dispatchEvent(new Event('online')));
    await fresh.getByRole('timer').waitFor();

    // Al volver atrás, el navegador muestra la página guardada, que estaba en pausa: se consulta enseguida
    await fresh.getByRole('link', { name: 'Ver el sorteo' }).click();
    await fresh.waitForURL(`${BASE}/sorteos/${watch}`);
    await fresh.goBack();
    await fresh.waitForURL(BASE + watchPath);
    await fresh.getByRole('timer').waitFor({ timeout: 1200 });

    // Si el JavaScript tarda en llegar, lo que trae el HTML ya es viejo
    const slow = await open();
    let released = 0;
    await slow.route('**/_next/static/chunks/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      released ||= Date.now();
      await route.continue();
    });
    const firstCheck = slow.waitForRequest(api).then(() => Date.now());
    await slow.goto(BASE + watchPath);
    const delay = (await firstCheck) - released;
    assert(delay < 900, `Con una carga lenta consulta en cuanto puede (${delay} ms después del JavaScript)`);
    console.log('✔ datos viejos: consulta enseguida; una respuesta anterior no deshace la página');

    // Una respuesta lenta trae una hora atrasada: el reloj no retrocede
    const edge = await createRaffle({ title: 'Bicicleta al límite', state: 'closed', draw: inMs(6000) });
    const late = await open();
    let lag = 0;
    await late.route(`**/api/sorteos/${edge}/estado`, async (route) => {
      const response = await route.fetch();
      const state = await response.json();
      await route.fulfill({ json: { ...state, serverNow: new Date(Date.parse(state.serverNow) - lag).toISOString() } });
    });
    await late.goto(`${BASE}/sorteos/${edge}/en-vivo`);
    await late.getByRole('timer').waitFor();
    await late.evaluate(() => {
      const spoken: string[] = [];
      Object.assign(window, { spoken });
      let last = '';
      new MutationObserver(() => {
        const text = document.querySelector('main [aria-live]')?.textContent ?? '';
        if (text !== last) spoken.push(text);
        last = text;
      }).observe(document.querySelector('main')!, { subtree: true, childList: true, characterData: true });
    });
    await late.locator('main').getByText('Resultado pendiente', { exact: true }).waitFor();
    lag = 4000;
    for (let look = 0; look < 40; look += 1) {
      assert((await late.getByRole('timer').count()) === 0, 'La cuenta regresiva no vuelve después de la hora');
      await late.waitForTimeout(100);
    }
    const announced = await late.evaluate(() => (window as unknown as { spoken: string[] }).spoken.filter((text) => text.includes('Resultado pendiente')).length);
    assert(announced === 1, `«Resultado pendiente» se anuncia una vez (${announced})`);
    console.log('✔ el reloj no retrocede');

    // La comprobación que falla no deja a la vista la anterior, y solo se anuncia el veredicto
    await page.goto(`${BASE}/resultados/${several}`);
    const verify = page.getByRole('button', { name: 'Verificar en mi navegador' });
    await verify.click();
    await page.getByText('Resultado verificado').waitFor();
    const verdict = await page.locator('main [aria-live]').allInnerTexts();
    assert(verdict.join('').trim() === 'Resultado verificado', `Solo se anuncia el veredicto (${verdict})`);
    await page.evaluate(() => { crypto.subtle.digest = () => Promise.reject(new Error('sin cálculo')); });
    await verify.click();
    await page.getByText('Tu navegador no pudo hacer el cálculo').waitFor();
    assert((await page.getByText('Resultado verificado').count()) === 0, 'Un cálculo fallido no convive con «Resultado verificado»');
    console.log('✔ comprobación repetida');

    // 8. Celular: el número no desborda, en reposo ni con más de cien días por delante
    const phone = await open({ viewport: PHONE, isMobile: true, hasTouch: true });
    const far = await createRaffle({ title: 'Bicicleta lejana', state: 'closed', draw: inMs(123 * 24 * 60 * MINUTE) });
    for (const path of ['/resultados', `/resultados/${single}`, `/resultados/${several}`, `/resultados/${replaced}`, `/sorteos/${single}/en-vivo`, `/sorteos/${several}/en-vivo`, `/sorteos/${far}/en-vivo`]) {
      await phone.goto(BASE + path);
      assert((await numbers(phone)).length > 0, `${path}: hay números a 390 px`);
      await checkFits(phone, `${path} a 390 px`);
    }
    await phone.goto(`${BASE}/resultados/${several}`);
    await phone.getByRole('button', { name: 'Verificar en mi navegador' }).click();
    await phone.getByText('Resultado verificado').waitFor();
    await checkFits(phone, 'La comprobación a 390 px');
    console.log('✔ a 390 px nada desborda');

    // 9. Con menos movimiento y sin JavaScript el resultado está completo
    for (const options of [{ reducedMotion: 'reduce' as const }, { javaScriptEnabled: false }]) {
      const quiet = await open(options);
      for (const path of [`/resultados/${single}`, `/sorteos/${single}/en-vivo`]) {
        await quiet.goto(BASE + path);
        const number = quiet.locator('main .ticket-number', { hasText: ticket }).first();
        assert(await number.isVisible(), `${path}: el número se ve (${JSON.stringify(options)})`);
      }
    }
    console.log('✔ menos movimiento y sin JavaScript');

    assert(errors.length === 0, `Errores de JavaScript: ${errors.join(' | ')}`);
    console.log('Resultados y sorteo en vivo correctos');
  } finally {
    await browser.close();
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error('FALLO:', error.message);
  process.exit(1);
});
