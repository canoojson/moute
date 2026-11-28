// Mide cuántas peticiones a /api/* hace un usuario por minuto en cada pantalla de Mou-te.
// Uso: node scripts/medir-peticiones.mjs [url-base] [segundos-por-pantalla]
//   p. ej. node scripts/medir-peticiones.mjs https://moute.canoojson.dev 120
// Necesita Chromium (CHROMIUM=/usr/bin/chromium por defecto) y horario de servicio para que haya tiempo real.
import puppeteer from 'puppeteer-core';

const BASE = process.argv[2] ?? 'https://moute.canoojson.dev';
const SEG = +(process.argv[3] ?? 120);
const CALENTAR = 15; // s de carga inicial que no se cuentan

const PANTALLAS = [
  ['Mapa general', '#/'],
  ['Ficha de parada (Colón, metro)', '#/parada/fgv:70'],
  ['Ficha de parada (EMT, Ajuntament)', '#/parada/emt:2219'],
  ['Ficha de línea (metro L1)', '#/linea/fgv:1'],
  ['Planificador «salir ahora» (Parc Científic → Plaça de l\'Ajuntament)', '#/ir?o=39.5152027,-0.4224448&on=Parc%20Cientific&d=39.4699,-0.3763&dn=Ajuntament'],
];

const navegador = await puppeteer.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', args: ['--no-sandbox', '--use-angle=swiftshader'] });

async function medir(nombre, hash, { segundoPlano = false } = {}) {
  const p = await navegador.newPage();
  await p.setViewport({ width: 400, height: 850, isMobile: true, deviceScaleFactor: 2 });
  // Sin «primera visita»: el tour (si existe) no debe influir en la medida.
  await p.evaluateOnNewDocument(() => { try { localStorage.setItem('moute.tour.v1', 'hecho'); } catch {} });
  let contando = false;
  const porRuta = new Map();
  let total = 0;
  p.on('request', (r) => {
    const u = new URL(r.url());
    if (!contando || !u.pathname.startsWith('/api/')) return;
    total++;
    const k = u.pathname.split('/').slice(0, 3).join('/');
    porRuta.set(k, (porRuta.get(k) ?? 0) + 1);
  });
  await p.goto(`${BASE}/${hash}`, { waitUntil: 'networkidle2', timeout: 60000 }).catch(() => {});
  await new Promise((r) => setTimeout(r, CALENTAR * 1000));
  let otra = null;
  if (segundoPlano) {
    // Simula la app en segundo plano / pantalla bloqueada.
    const cdp = await p.createCDPSession();
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
    otra = await navegador.newPage();
    await otra.goto('about:blank');
    await otra.bringToFront();
    await p.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  }
  contando = true;
  await new Promise((r) => setTimeout(r, SEG * 1000));
  contando = false;
  await otra?.close();
  await p.close();
  const porMin = (total * 60) / SEG;
  return { nombre: segundoPlano ? `${nombre} — en segundo plano` : nombre, total, porMin: Math.round(porMin * 10) / 10, porRuta: Object.fromEntries([...porRuta].map(([k, v]) => [k, Math.round((v * 600) / SEG) / 10])) };
}

const filas = [];
for (const [n, h] of PANTALLAS) { const r = await medir(n, h); filas.push(r); console.log(JSON.stringify(r)); }
filas.push(await medir(PANTALLAS[0][0], PANTALLAS[0][1], { segundoPlano: true }));
console.log(JSON.stringify(filas.at(-1)));
await navegador.close();

console.log(`\n| Pantalla | Peticiones/min | Desglose (/min) |\n|---|---:|---|`);
for (const f of filas) console.log(`| ${f.nombre} | ${f.porMin} | ${Object.entries(f.porRuta).map(([k, v]) => `${k} ${v}`).join(', ') || '—'} |`);
