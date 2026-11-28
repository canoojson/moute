// Compone los fotogramas de un vídeo a partir de una línea de tiempo y de las capturas de la app.
//   node scripts/componer.mjs lineas/horizontal.json render/horizontal [procesos=4]
// Salida: <carpeta>/000001.jpg … a los fps de la línea de tiempo. Luego scripts/montar.sh hace el vídeo.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const RAIZ = new URL('..', import.meta.url).pathname; // promo/
const [lineaRel, salidaRel, procArg] = process.argv.slice(2);
if (!lineaRel || !salidaRel) { console.error('Uso: node scripts/componer.mjs <linea.json> <carpeta-salida> [procesos]'); process.exit(1); }
const tl = JSON.parse(fs.readFileSync(path.join(RAIZ, lineaRel), 'utf8'));
const salida = path.join(RAIZ, salidaRel);
fs.mkdirSync(salida, { recursive: true });
const PROC = +(procArg ?? 4);
const N = Math.round(tl.duracion * tl.fps);

// Servidor estático mínimo de promo/ (fuentes, compositor y capturas).
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const servidor = http.createServer((req, res) => {
  const f = path.join(RAIZ, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(f)] ?? 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
const puerto = servidor.address().port;

const navegador = await puppeteer.launch({
  executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium',
  args: ['--no-sandbox', '--hide-scrollbars', '--force-color-profile=srgb', '--force-device-scale-factor=1', '--font-render-hinting=none',
    '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'],
});

async function trozo(desde, hasta) {
  const p = await navegador.newPage();
  await p.setViewport({ width: tl.ancho, height: tl.alto, deviceScaleFactor: 1 });
  p.on('pageerror', (e) => console.error('Error en el compositor:', e.message));
  await p.goto(`http://127.0.0.1:${puerto}/compositor/index.html?tl=${encodeURIComponent(lineaRel)}`, { waitUntil: 'networkidle0' });
  await p.waitForFunction('window.listo === true', { timeout: 30000 });
  const cdp = await p.createCDPSession();
  for (let f = desde; f < hasta; f++) {
    if (fs.existsSync(path.join(salida, `${String(f + 1).padStart(6, '0')}.jpg`))) continue; // reanudar
    await p.evaluate((t) => window.renderFrame(t), f / tl.fps);
    const r = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95, fromSurface: true });
    fs.writeFileSync(path.join(salida, `${String(f + 1).padStart(6, '0')}.jpg`), Buffer.from(r.data, 'base64'));
    if ((f - desde) % 600 === 0) console.log(`${path.basename(salida)}: ${f}/${N}`);
  }
  await p.close();
}

if (process.env.TIEMPOS) {
  // Vista previa: solo unos instantes (TIEMPOS=2,8.5,20) → <carpeta>/t<seg>.jpg
  const p = await navegador.newPage();
  await p.setViewport({ width: tl.ancho, height: tl.alto, deviceScaleFactor: 1 });
  p.on('pageerror', (e) => console.error('Error en el compositor:', e.message));
  await p.goto(`http://127.0.0.1:${puerto}/compositor/index.html?tl=${encodeURIComponent(lineaRel)}`, { waitUntil: 'networkidle0' });
  await p.waitForFunction('window.listo === true', { timeout: 30000 });
  for (const t of process.env.TIEMPOS.split(',').map(Number)) {
    await p.evaluate((t) => window.renderFrame(t), t);
    await p.screenshot({ path: path.join(salida, `t${t}.jpg`), type: 'jpeg', quality: 92 });
  }
  await navegador.close(); servidor.close(); process.exit(0);
}

const t0 = Date.now();
const paso = Math.ceil(N / PROC);
await Promise.all(Array.from({ length: PROC }, (_, k) => trozo(k * paso, Math.min(N, (k + 1) * paso))));
await navegador.close();
servidor.close();
console.log(`${N} fotogramas en ${Math.round((Date.now() - t0) / 1000)} s → ${salida}`);
