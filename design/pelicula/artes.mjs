/** Impresos de la película (boleto, celular, sello y etiqueta) a partir de HTML. Uso: FONT=archivo.woff2 node design/pelicula/artes.mjs */
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const OUT = new URL('./art/', import.meta.url).pathname;
const font = readFileSync(process.env.FONT).toString('base64');
const N = '#0d1b45', O = '#ff7a1a', S = '#cddbff', B = '#1746d1';
const G = '#f2c13f';
const STAR = 'M211.500 133L231 180.500L283 187L245.500 222L257 271.500L211.500 249.500L165.500 271.500L177 222L139.500 187L191.500 180.500Z';
/** La estrella del logo, para el fondo de los impresos */
const star = (color) => `<svg viewBox="130 122 163 160"><path fill="${color}" stroke="${color}" stroke-width="17" stroke-linejoin="round" d="${STAR}"/></svg>`;
/** El logo: boleto con estrella y destello */
const mark = (color) => `<svg viewBox="57 77 304 258"><path fill="none" stroke="${color}" stroke-width="18.500" stroke-linejoin="round" d="M95 87.500H322.500A27.500 27.500 0 0 1 350 115V167.500A39.500 39.500 0 0 0 350 246V296.500A27.500 27.500 0 0 1 322.500 324H95A27.500 27.500 0 0 1 67.500 296.500V246A39.500 39.500 0 0 0 67.500 167.500V115A27.500 27.500 0 0 1 95 87.500Z"/><path fill="${color}" stroke="${color}" stroke-width="17" stroke-linejoin="round" d="${STAR}"/><path fill="${color}" stroke="${color}" stroke-width="5" stroke-linejoin="round" d="M294.500 120C297.500 133 300 136 312 139C300 142 297.500 146 294.500 158.500C291.500 146 289 142 277 139C289 136 291.500 133 294.500 120Z"/></svg>`;
const css = `@font-face{font-family:A;src:url(data:font/woff2;base64,${font});font-weight:100 900;font-stretch:62% 125%}
*{box-sizing:border-box;margin:0}body{font-family:A;color:${N};width:100vw;height:100vh;overflow:hidden;position:relative}
.x{font-stretch:122%;font-weight:850;letter-spacing:-.045em;line-height:.9}.n{font-stretch:62%;font-weight:850;line-height:.8;font-variant-numeric:tabular-nums}
.s{font-weight:650;line-height:1.2}.abs{position:absolute}`;
const main = (stamp) => `<body style="background:#fff">
<div class="abs" style="right:-170px;top:-190px;width:1040px;transform:rotate(12deg)">${star(S)}</div>
<div class="abs x" style="left:110px;top:120px;font-size:300px">Tu<br>Suerte</div>
<div class="abs s" style="left:122px;bottom:112px;font-size:62px">Boleto de participación<br>Un número único por boleto</div>
${stamp ? `<div class="abs" style="right:90px;bottom:110px;transform:rotate(-9deg);color:${B};border:18px solid;border-radius:34px;padding:34px 46px;font-size:124px;font-stretch:88%;font-weight:850;line-height:1.04;opacity:.93">Pago<br>verificado</div>` : ''}`;
const stub = (digits) => `<body style="background:${N};color:#fff">
<div class="abs s" style="left:90px;top:120px;font-size:62px">Boleto n.º</div>
<div class="abs n" style="left:84px;top:500px;font-size:222px;${digits ? '' : 'opacity:.35'}">${digits || '––––––'}</div>
<div class="abs" style="left:86px;top:800px;width:170px">${mark(G)}</div>
<div class="abs s" style="left:90px;bottom:90px;font-size:54px;color:${S}">Ejemplo</div>`;
const mini = (digits, win) => `<body style="background:${win ? O : '#fff'};display:flex">
<div style="flex:3;position:relative;overflow:hidden"><div class="abs" style="right:-60px;top:-50px;width:420px;transform:rotate(14deg)">${star(win ? '#ffa364' : S)}</div>
<div class="abs n" style="left:40px;bottom:50px;font-size:204px">${digits}</div><div class="abs x" style="left:42px;top:44px;font-size:64px">TuSuerte</div></div>
<div style="flex:1.3;background:${N};color:#fff;position:relative"><div class="abs" style="left:50%;top:50%;width:170px;translate:-50% -50%">${mark(G)}</div></div>`;
const phone = (done) => `<body style="background:#fff;padding:90px 70px;display:flex;flex-direction:column">
<div class="s" style="font-size:44px;text-align:center">${done ? 'Listo' : 'Transferir'}</div>
<div style="margin:120px auto 0;width:300px;height:300px;border-radius:50%;background:${done ? B : S};display:grid;place-items:center">${done ? '<svg width="170" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.500l5.500 5.500L20 7"/></svg>' : `<div style="width:190px">${mark(N)}</div>`}</div>
<div class="n" style="font-size:330px;text-align:center;margin-top:110px">$3,00</div>
<div class="x" style="font-size:62px;line-height:1.05;text-align:center;margin-top:70px">${done ? 'Transferencia<br>realizada' : 'Un boleto<br>TuSuerte'}</div>
<div style="margin-top:auto;border-radius:99px;background:${done ? S : N};color:${done ? N : '#fff'};padding:46px;font-size:52px;font-weight:750;text-align:center">${done ? 'Guardar comprobante' : 'Transferir'}</div>
<div class="s" style="font-size:34px;text-align:center;margin-top:40px;opacity:.7">Ejemplo</div>`;
const back = `<body style="background:${O}"><div class="abs" style="left:50%;top:50%;width:900px;translate:-50% -50%">${mark('#ff9142')}</div>`;
const label = `<body style="background:#fff;padding:80px"><div class="x" style="font-size:210px">Tu<br>Suerte</div><div class="s abs" style="left:86px;bottom:80px;font-size:64px">Premio para el<br>boleto 000482</div><div class="abs" style="right:70px;bottom:80px;width:300px">${mark(N)}</div>`;

const jobs = [['main', 1800, 1200, main(false)], ['main_stamp', 1800, 1200, main(true)], ['stub', 780, 1200, stub('')], ['stub_num', 780, 1200, stub('000482')], ['back', 1800, 1200, back],
  ['phone0', 860, 1780, phone(false)], ['phone1', 860, 1780, phone(true)], ['label', 1000, 1000, label], ['mini_win', 860, 400, mini('000482', true)],
  // Cada boleto de la lista tiene un número distinto; ninguno es el ganador
  ...Array.from({ length: 104 }, (_, i) => [`mini${i}`, 860, 400, mini(String((i * 137 + 23) % 941 + 1).padStart(6, '0'), false)])];
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage();
for (const [name, width, height, body] of jobs) {
  await page.setViewportSize({ width, height });
  await page.setContent(`<style>${css}</style>${body}`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${OUT}${name}.png` });
}
await browser.close();
