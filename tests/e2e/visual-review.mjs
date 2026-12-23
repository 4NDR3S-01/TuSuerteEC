/**
 * Revisión visual: recorre las páginas con cada rol, en tema claro y oscuro, en móvil y escritorio.
 * Guarda capturas y falla si alguna página tiene desplazamiento horizontal (contenido más ancho que la pantalla)
 * o errores de JavaScript.
 *
 *   BASE_URL=http://localhost:3100 SCREENSHOTS_DIR=/tmp/capturas RAFFLE_ID=… DRAWN_RAFFLE_ID=… \
 *     CANCELED_RAFFLE_ID=… LIVE_RAFFLE_ID=… PAYMENT_ID=… PERSON_ID=… \
 *     node tests/e2e/visual-review.mjs
 */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const OUT = process.env.SCREENSHOTS_DIR ?? null;
// ROLE=staff limita la revisión a un rol, para repartirla entre varios procesos
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const { RAFFLE_ID, DRAWN_RAFFLE_ID, CANCELED_RAFFLE_ID, LIVE_RAFFLE_ID, PAYMENT_ID, PERSON_ID } = process.env;

const ROUTES = {
  anon: ['/', '/sorteos', `/sorteos/${RAFFLE_ID}`, `/sorteos/${CANCELED_RAFFLE_ID}`, `/sorteos/${LIVE_RAFFLE_ID}`, `/sorteos/${LIVE_RAFFLE_ID}/en-vivo`, `/sorteos/${DRAWN_RAFFLE_ID}/en-vivo`, '/resultados', `/resultados/${DRAWN_RAFFLE_ID}`, '/ayuda', '/sobre-nosotros', '/terminos', '/bases', '/privacidad', '/reembolsos', '/iniciar-sesion', '/registro', '/recuperar', '/restablecer-clave', '/no-existe-404'],
  participant: ['/app', '/app/sorteos', `/app/sorteos/${RAFFLE_ID}`, '/app/participaciones', '/app/participaciones?estado=terminados', `/app/pagos/${PAYMENT_ID}`, '/app/planes', '/app/referidos', '/app/cuenta'],
  staff: ['/staff', '/staff/pagos', '/staff/ganadores', '/staff/sorteos/transmisiones', '/staff/sorteos', `/staff/sorteos/${RAFFLE_ID}`, `/staff/sorteos/${DRAWN_RAFFLE_ID}?ver=ganadores&estado=all`, '/staff/cuenta'],
  admin: ['/administrador', '/administrador/sorteos', '/administrador/sorteos/nuevo', `/administrador/sorteos/${RAFFLE_ID}`, `/administrador/sorteos/${RAFFLE_ID}/editar`, `/administrador/sorteos/${CANCELED_RAFFLE_ID}?ver=devoluciones&estado=paid`, `/administrador/sorteos/${DRAWN_RAFFLE_ID}?ver=historial`, `/administrador/sorteos/${DRAWN_RAFFLE_ID}?ver=boletos`, `/administrador/personas/${PERSON_ID}`, '/administrador/sorteos/calendario', '/administrador/personas/ganadores', '/administrador/sorteos/transmisiones', '/administrador/dinero/pagos', '/administrador/ajustes/cobros', '/administrador/promocion/planes', '/administrador/promocion/descuentos', '/administrador/promocion/referidos', '/administrador/personas/equipo', '/administrador/ajustes/negocio', '/administrador/ajustes/correo', '/administrador/dinero/ingresos', '/administrador/dinero/devoluciones', '/administrador/ajustes/plazos', '/administrador/personas/participantes', '/administrador/ajustes/registro', '/administrador/ajustes/cuenta', `/sorteo/${DRAWN_RAFFLE_ID}/ejecutar`],
};

const ACCOUNTS = {
  participant: [process.env.PARTICIPANT_EMAIL ?? 'ana@test.local', process.env.PARTICIPANT_PASSWORD ?? 'Clave12345'],
  staff: [process.env.STAFF_EMAIL ?? 'staff@test.local', process.env.STAFF_PASSWORD ?? 'Clave12345'],
  admin: [process.env.ADMIN_EMAIL ?? 'admin@tusuerte.local', process.env.ADMIN_PASSWORD ?? 'Admin12345'],
};

const VIEWPORTS = { movil: { width: 390, height: 844 }, escritorio: { width: 1366, height: 900 } };
const THEMES = ['light', 'dark'];

async function login(page, [email, password]) {
  await page.goto(`${BASE}/iniciar-sesion`);
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/iniciar-sesion'), { timeout: 30000, waitUntil: 'commit' }).catch(async () => {
    const messages = await page.locator('[role=alert]').allInnerTexts();
    throw new Error(`No se pudo iniciar sesión como ${email}: ${messages.join(' | ') || page.url()}`);
  });
}

function slug(path) {
  return path.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'inicio';
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', args: ['--no-sandbox'] });
  const problems = [];
  if (OUT) mkdirSync(OUT, { recursive: true });

  for (const [role, routes] of Object.entries(ROUTES)) {
    if (process.env.ROLE && process.env.ROLE !== role) continue;
    // Cada combinación de pantalla y tema usa su propia sesión: se revisan a la vez
    await Promise.all(Object.entries(VIEWPORTS).flatMap(([viewportName, viewport]) =>
      THEMES.map(async (theme) => {
        const context = await browser.newContext({ viewport, colorScheme: theme, locale: 'es-EC' });
        await context.addInitScript((value) => window.localStorage.setItem('theme-preference', value), theme);
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message.slice(0, 100)));
        if (role !== 'anon') await login(page, ACCOUNTS[role]);

        for (const path of routes) {
          if (ONLY && !ONLY.test(path)) continue;
          errors.length = 0;
          // En modo desarrollo la primera compilación puede abortar la navegación: se reintenta una vez
          await page.goto(BASE + path, { waitUntil: 'networkidle' }).catch(() => page.goto(BASE + path, { waitUntil: 'networkidle' }));
          await page.waitForTimeout(300);
          // Si parte de los datos llega tarde, React 19 redibuja la página y avisa con el error 418 (cerca del 1 % de las cargas).
          // Un error nuestro se repetiría en cada carga: solo cuenta si vuelve a salir.
          if (errors.length && errors.every((message) => message.includes('#418'))) {
            errors.length = 0;
            await page.reload({ waitUntil: 'networkidle' });
            await page.waitForTimeout(300);
          }
          const overflow = await page.evaluate(() => {
            const width = document.documentElement.clientWidth;
            if (document.documentElement.scrollWidth <= width + 1) return null;
            const offenders = [];
            for (const element of document.querySelectorAll('body *')) {
              const rect = element.getBoundingClientRect();
              if (rect.right > width + 1 && rect.width > 0 && getComputedStyle(element).position !== 'fixed') {
                // Ignorar descendientes de contenedores con scroll horizontal propio
                let parent = element.parentElement;
                let scrollable = false;
                while (parent) {
                  const style = getComputedStyle(parent);
                  if (/(auto|scroll|hidden)/.test(style.overflowX)) { scrollable = true; break; }
                  parent = parent.parentElement;
                }
                if (!scrollable) offenders.push(`${element.tagName.toLowerCase()}.${String(element.className).slice(0, 60)} (${Math.round(rect.right)}px)`);
              }
              if (offenders.length >= 3) break;
            }
            return { scrollWidth: document.documentElement.scrollWidth, width, offenders };
          });
          const label = `${role} ${viewportName} ${theme} ${path}`;
          if (overflow) problems.push(`${label}: desborde horizontal ${overflow.scrollWidth}px > ${overflow.width}px ${overflow.offenders.join(' | ')}`);
          if (errors.length) problems.push(`${label}: errores JS ${errors.join(' | ')}`);
          if (OUT) await page.screenshot({ path: `${OUT}/${role}-${viewportName}-${theme}-${slug(path)}.png`, fullPage: true });
        }
        await context.close();
      }),
    ));
    console.log(`✔ ${role}`);
  }

  await browser.close();
  if (problems.length) {
    console.log(`\n${problems.length} problema(s):\n${problems.join('\n')}`);
    process.exit(1);
  }
  console.log('Sin desbordes horizontales ni errores de JavaScript');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
